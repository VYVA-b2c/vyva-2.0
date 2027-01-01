import { trailScore } from "../../shared/trailScore.js";
import {directProfile} from "./attentionProfile.js";
import type { Pool } from "pg";
import { createHash, createHmac } from "node:crypto";
import { z } from "zod";

export function recoveryKeys(secret:string,owner:string) {
  if (secret.length<32) throw Error("Recovery key unavailable");
  const derive=(purpose:string)=>createHmac("sha256",secret).update(JSON.stringify(["b2c.trails.v1",purpose,owner])).digest("base64url");
  return {owner, scope:derive("scope"), key:derive("journal")};
}
const int=z.number().int();
const schema=z.object({
  trailScoreVersion:z.literal(2).optional(),
  attempt:z.string().uuid(), scope:z.string(), played:z.string().datetime(),
  offset:int.min(-840).max(840), language:z.enum(["en","es","it","fr","de","pt"]),
  config:z.string().uuid().nullable(), tier:int.min(1).max(20),
  kind:z.enum(["numeric","alternating"]), total:int.min(5).max(25),
  par:int.positive().max(600000), elapsed:int.positive().max(2147483647).nullable(),
  correct:int.nonnegative(), errors:int.nonnegative().max(2147483647), abandoned:z.boolean()
}).strict();
export class InvalidAttempt extends Error {}
function check(ok:unknown): asserts ok { if(!ok) throw new InvalidAttempt(); }
const day=(ms:number)=>new Date(ms).toISOString().slice(0,10);
export async function saveTrail(pool:Pool, owner:string, scope:string, input:unknown) {
  const parsed=schema.safeParse(input);
  check(parsed.success);
  const a=parsed.data;
  check(a.scope===scope && (a.abandoned ? a.correct<a.total : a.correct===a.total && a.elapsed!==null));
  const when=Date.parse(a.played);
  check(Math.abs(Date.now()-when)<=8*86400000 && when<=Date.now()+300000);
  const key="vyva.trails.v1."+a.attempt;
  const fingerprint=createHash("sha256").update(JSON.stringify(a)).digest("hex");
  const db=await pool.connect();
  try {
    await db.query("BEGIN");
    await db.query("SET LOCAL lock_timeout='5s'");
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",["trails:"+owner]);
    check(await directProfile(db,owner,true));
    const prior=(await db.query("SELECT activity_type,metadata,source_session_id FROM public.cognitive_session_index WHERE user_id=$1 AND client_result_id=$2",[owner,key])).rows[0];
    const state=async()=> (await db.query("SELECT *,last_streak_date::text AS day FROM public.number_trails_user_state WHERE user_id=$1 FOR UPDATE",[owner])).rows[0];
    if(prior){
      check(prior.activity_type==="number_trails" && prior.metadata?.attemptHash===fingerprint && prior.source_session_id);
      const current=await state();
      await db.query("COMMIT");
      return {attempt:a.attempt,id:prior.source_session_id,state:current,replayed:true};
    }
    if(a.config){
      const c=(await db.query("SELECT * FROM public.number_trails_configs WHERE id=$1",[a.config])).rows[0];
      check(c && c.difficulty_tier===a.tier && c.trail_type===a.kind && c.node_count===a.total && c.par_time_seconds*1000===a.par);
    } else {
      const expected=practice[a.tier-1];
      check(expected.nodeCount===a.total && expected.parSeconds*1000===a.par && expected.trailType===a.kind);
    }
    // Preserve the formula and receipt fingerprint of unversioned queued attempts.
    const v2=a.trailScoreVersion===2
      ? trailScore(a.correct,a.total,a.elapsed,a.par,a.abandoned,a.errors) : null;
    const acc=v2?.accuracy_pct ?? a.correct/a.total*100;
    const speed=a.abandoned?0:Math.min(100,Math.max(0,100*(1-(a.elapsed!/a.par-1))));
    const score=v2?.score ?? (a.abandoned?0:Math.round(acc*6+speed*4));
    const combined=v2?.combined_accuracy_pct ?? Number(((acc+speed)/2).toFixed(2));
    const {id}=(await db.query(`INSERT INTO public.number_trails_sessions
      (user_id,played_at,config_id,difficulty_tier,trail_type,node_count,nodes_correct,nodes_total,errors,completion_time_ms,par_time_ms,accuracy_pct,speed_pct,completed,abandoned,score)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
      [owner,a.played,a.config,a.tier,a.kind,a.total,a.correct,a.total,a.errors,a.elapsed,a.par,acc.toFixed(2),speed.toFixed(2),!a.abandoned,a.abandoned,score])).rows[0];
    await db.query(`INSERT INTO public.cognitive_session_index
      (user_id,activity_type,domain,secondary_domain,difficulty,difficulty_scale,completed,abandoned,score,accuracy_pct,speed_pct,duration_seconds,played_at,language,source,source_table,source_session_id,client_result_id,metadata)
      VALUES ($1,'number_trails','processing_speed','executive_function',$2,'tier',$3,$4,$5,$6,$7,$8,$9,$10,'number_trails','number_trails_sessions',$11,$12,$13)`,
      [owner,a.tier,!a.abandoned,a.abandoned,score,v2?.accuracy_pct ?? combined,speed.toFixed(2),a.elapsed?Math.max(1,Math.round(a.elapsed/1000)):0,a.played,a.language,id,key,
        {...(v2 ? {trailScoreVersion:2} : {}),mode:"touch",configId:a.config,trailType:a.kind,nodeCount:a.total,nodesCorrect:a.correct,nodesTotal:a.total,errors:a.errors,parTimeMs:a.par,attemptHash:fingerprint}]);
    if(!a.abandoned){
      await db.query("INSERT INTO public.number_trails_user_state(user_id) VALUES ($1) ON CONFLICT DO NOTHING",[owner]);
      const old=await state();
      const local=when-a.offset*60000, today=day(local);
      const current=old.current_tier===a.tier;
      let wins=current?(combined>=75?old.consecutive_wins+1:0):old.consecutive_wins;
      let losses=current?(combined<45?old.consecutive_losses+1:0):old.consecutive_losses;
      let tier=old.current_tier, count=old.sessions_at_tier+Number(current);
      if(current && ((wins>=3 && tier<20)||(losses>=3 && tier>1))){
        if(wins>=3) tier++;
        wins=losses=count=0;
      }
      const streak=old.day>=today?old.streak_days:old.day===day(local-86400000)?old.streak_days+1:1;
      await db.query(`UPDATE public.number_trails_user_state SET current_tier=$2,sessions_at_tier=$3,
        consecutive_wins=$4,consecutive_losses=$5,total_sessions=total_sessions+1,best_score=greatest(best_score,$6),
        last_played_at=greatest(last_played_at,$7::timestamptz),streak_days=$8,
        last_streak_date=greatest(last_streak_date,$9::date),updated_at=now() WHERE user_id=$1`,
        [owner,tier,count,wins,losses,score,a.played,streak,today]);
    }
    const current=await state();
    await db.query("COMMIT");
    return {attempt:a.attempt,id,state:current,replayed:false};
  } catch(e) { await db.query("ROLLBACK").catch(()=>{}); throw e; }
  finally {db.release();}
}

const practice = [
  { trailType: "numeric", nodeCount: 5, parSeconds: 30 },
  { trailType: "numeric", nodeCount: 8, parSeconds: 45 },
  { trailType: "numeric", nodeCount: 10, parSeconds: 55 },
  { trailType: "numeric", nodeCount: 12, parSeconds: 65 },
  { trailType: "numeric", nodeCount: 15, parSeconds: 80 },
  { trailType: "alternating", nodeCount: 8, parSeconds: 50 },
  { trailType: "alternating", nodeCount: 10, parSeconds: 65 },
  { trailType: "alternating", nodeCount: 14, parSeconds: 85 },
  { trailType: "alternating", nodeCount: 18, parSeconds: 110 },
  { trailType: "alternating", nodeCount: 25, parSeconds: 150 },
  { trailType: "numeric", nodeCount: 18, parSeconds: 95 },
  { trailType: "numeric", nodeCount: 20, parSeconds: 105 },
  { trailType: "alternating", nodeCount: 18, parSeconds: 105 },
  { trailType: "alternating", nodeCount: 20, parSeconds: 118 },
  { trailType: "alternating", nodeCount: 22, parSeconds: 132 },
  { trailType: "numeric", nodeCount: 22, parSeconds: 105 },
  { trailType: "alternating", nodeCount: 22, parSeconds: 118 },
  { trailType: "numeric", nodeCount: 25, parSeconds: 120 },
  { trailType: "alternating", nodeCount: 24, parSeconds: 128 },
  { trailType: "alternating", nodeCount: 25, parSeconds: 136 },
];
