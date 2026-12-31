import type { Pool } from "pg";
import { createHash } from "node:crypto";
import { z } from "zod";
import { pairedAttention } from "./pairedAttention.js";

const count = z.number().int().min(0).max(256);
const body = z.strictObject({
  owner: z.string().uuid(), resultId: z.string().uuid(), sequenceId: z.string().uuid(),
  tier: z.number().int().min(1).max(20), language: z.enum(["en","es","de","fr","it","pt"]),
  attempts: count.min(1), correct: count, hits: count, misses: count, falseAlarms: count,
  points: z.number().int().min(0).max(1000), accuracy: z.number().min(0).max(100),
  seconds: z.number().int().min(1).max(86400), day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  finished: z.string().datetime(), review: z.unknown().optional(),
});
export class DualConflict extends Error {}
function check(ok: unknown): asserts ok { if (!ok) throw new DualConflict(); }

// One connection, one transaction. Committed replays are readable during drain.
export async function finishDual(pool: Pool, owner: string, input: unknown) {
  const {review,...r}=body.parse(input);
  check(owner===r.owner);
  const key="dual:atomic:v1:"+r.resultId;
  const digest=createHash("sha256").update(JSON.stringify(r)).digest("hex");
  const tx=await pool.connect();
  let discard=false;
  try {
    await tx.query("begin");
    await tx.query("set local lock_timeout='3s'");
    await tx.query("set local statement_timeout='5s'");
    const self=await tx.query(`select u.id from users u join profiles p on p.id=u.active_profile_id
      where u.id=$1 and p.id=u.id and not exists(select 1 from profile_memberships m
      where m.user_id=u.id and m.profile_id=p.id and m.status='active' and m.role<>'elder')
      for update of u`,[owner]);
    check(self.rows.length===1);
    const prior=(await tx.query(`select source_session_id,metadata from cognitive_session_index
      where user_id=$1 and client_result_id=$2 and activity_type='dual_task_walk'`,[owner,key])).rows[0];
    const state=(await tx.query(`select *,last_streak_date::text as previous_day from dual_task_user_state
      where user_id=$1 for update`,[owner])).rows[0];
    check(state);
    if(prior){
      check(prior.metadata?.dualCommit===digest && prior.source_session_id);
      await tx.query("commit");
      return {id:prior.source_session_id,resultId:r.resultId,created:false,state};
    }
    check(process.env.BC_DUAL_ATOMIC==="true");
    const at=Date.parse(r.finished);
    const midnight=Date.parse(r.day+"T00:00:00Z");
    check(Number.isFinite(midnight) && new Date(midnight).toISOString().slice(0,10)===r.day &&
      at>=midnight-14*3600000 && at<midnight+36*3600000 &&
      at<=Date.now()+300000 && at>=Date.now()-86400000);
    check(state.current_tier===r.tier && (!state.last_played_at || +new Date(state.last_played_at)<=at));
    const seq=(await tx.query(`select jsonb_array_length(expected_answers) as steps, match_count, symbol_count
      from dual_task_sequences where id=$1 and difficulty_tier=$2 and is_active for share`,
      [r.sequenceId,r.tier])).rows[0];
    check(seq && seq.steps===r.attempts && r.correct<=r.attempts &&
      r.hits+r.misses===seq.match_count && r.falseAlarms<=seq.symbol_count-seq.match_count);
    const precision=r.hits/Math.max(1,r.hits+r.falseAlarms);
    const recall=r.hits/Math.max(1,seq.match_count);
    const f1=2*precision*recall/Math.max(0.001,precision+recall);
    const serial=Math.round(r.correct/r.attempts*10000)/100;
    const tap=Math.round(f1*10000)/100;
    check(r.points===Math.round(r.correct/r.attempts*400+f1*400+200) &&
      r.accuracy===Math.round((serial+tap)/2*100)/100);
    const id=(await tx.query(`insert into dual_task_sessions
      (user_id,played_at,sequence_id,difficulty_tier,serial7s_attempts,serial7s_correct,
       serial7s_accuracy_pct,tap_hits,tap_misses,tap_false_positives,tap_accuracy_pct,
       dual_task_score,completed,abandoned,duration_seconds)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,true,false,$13) returning id`,
      [owner,r.finished,r.sequenceId,r.tier,r.attempts,r.correct,serial,r.hits,r.misses,
       r.falseAlarms,tap,r.points,r.seconds])).rows[0].id;
    const metadata:Record<string,unknown>={mode:"touch",dualCommit:digest,sequenceId:r.sequenceId,
      serial7sAttempts:r.attempts,serial7sCorrect:r.correct,tapHits:r.hits,tapMisses:r.misses,
      tapFalsePositives:r.falseAlarms};
    if(review){
      await tx.query("savepoint comparison");
      try {
        // Only the read methods of pairedAttention are used on this transaction.
        // Storage issues parallel reads on a pool. Queue them on this one client.
        let tail:Promise<unknown>=Promise.resolve();
        const reader={query:(sql:string,args:unknown[])=>{
          const result=tail.then(()=>tx.query(sql,args));
          tail=result;
          return result;
        }} as unknown as Pool;
        metadata.attentionComparison=await pairedAttention(reader).compare(owner,{
          activityType:"dual_task_walk",completed:true,abandoned:false,source:"dual_task_walk",
          sourceTable:"dual_task_sessions",sourceSessionId:id,difficulty:r.tier,difficultyScale:"tier",
          language:r.language,score:r.points,accuracyPct:r.accuracy,metadata
        },review);
      } catch {
        await tx.query("rollback to savepoint comparison");
        metadata.attentionComparison={schema:"attention.paired.v1",purpose:"review_only",status:"unavailable"};
      }
      await tx.query("release savepoint comparison");
    }
    await tx.query(`insert into cognitive_session_index
      (user_id,activity_type,domain,secondary_domain,difficulty,difficulty_scale,completed,abandoned,
       score,accuracy_pct,duration_seconds,played_at,language,source,source_table,source_session_id,client_result_id,metadata)
      values ($1,'dual_task_walk','attention','executive_function',$2,'tier',true,false,
       $3,$4,$5,$6,$7,'dual_task_walk','dual_task_sessions',$8,$9,$10)`,
      [owner,r.tier,r.points,r.accuracy,r.seconds,r.finished,r.language,id,key,JSON.stringify(metadata)]);
    let tier=r.tier, sessions=(state.sessions_at_tier??0)+1;
    let wins=r.accuracy>=70?(state.consecutive_wins??0)+1:0;
    let losses=r.accuracy<40?(state.consecutive_losses??0)+1:0;
    if(wins>=3 && tier<20){ tier++; wins=losses=sessions=0; }
    else if(losses>=3 && tier>1){ tier--; wins=losses=sessions=0; }
    const yesterday=new Date(midnight-86400000).toISOString().slice(0,10);
    const streak=state.previous_day===r.day?(state.streak_days??0):
      state.previous_day===yesterday?(state.streak_days??0)+1:1;
    const next=(await tx.query(`update dual_task_user_state set current_tier=$2,sessions_at_tier=$3,
      consecutive_wins=$4,consecutive_losses=$5,total_sessions=coalesce(total_sessions,0)+1,
      best_score=greatest(coalesce(best_score,0),$6),last_played_at=$7,streak_days=$8,
      last_streak_date=$9,updated_at=now() where user_id=$1 returning *`,
      [owner,tier,sessions,wins,losses,r.points,r.finished,streak,r.day])).rows[0];
    check(next);
    await tx.query("commit");
    return {id,resultId:r.resultId,created:true,state:next};
  } catch(error) {
    try { await tx.query("rollback"); } catch { discard=true; }
    throw error;
  } finally { tx.release(discard); }
}
