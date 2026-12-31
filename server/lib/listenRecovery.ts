import {directProfile} from "./attentionProfile.js";
import {revise,signature,revision} from "../../shared/listenRevision.js";
import {computeListenCloselyResult, LISTEN_CLOSELY_FALLBACK_SOUNDSCAPES} from "../../src/games/shared/listenCloselyData.js";
import type { Pool } from "pg";
import { createHash, createHmac } from "node:crypto";
import { z } from "zod";

export function recoveryKeys(secret:string,owner:string) {
  if (secret.length<32) throw Error("Recovery key unavailable");
  const derive=(purpose:string)=>createHmac("sha256",secret).update(JSON.stringify(["b2c.listen.v1",purpose,owner])).digest("base64url");
  return {owner, scope:derive("scope"), key:derive("journal")};
}
const int=z.number().int();
const schema=z.object({
  attempt:z.string().uuid(), scope:z.string(), played:z.string().datetime(),
  offset:int.min(-840).max(840), language:z.enum(["en","es","it","fr","de","pt"]),
  item:z.union([z.string().uuid(),z.string().regex(/^local-listen-[0-9]{1,2}-[0-9]{2}$/)]),
  signature:z.string().max(4096),revision:z.literal("listen.mobile.v2"),
  tier:int.min(1).max(20),taps:z.array(z.number().finite().nonnegative()).max(2500),
  choice:z.string().max(20).nullable(),abandoned:z.boolean()
}).strict();
export class InvalidAttempt extends Error {}
function check(ok:unknown): asserts ok { if(!ok) throw new InvalidAttempt(); }
const day=(ms:number)=>new Date(ms).toISOString().slice(0,10);
export async function saveListen(pool:Pool, owner:string, scope:string, input:unknown) {
  const parsed=schema.safeParse(input);
  check(parsed.success);
  const a=parsed.data;
  check(a.scope===scope);
  const when=Date.parse(a.played);
  check(Math.abs(Date.now()-when)<=8*86400000 && when<=Date.now()+300000);
  const key="vyva.listen.v1."+a.attempt;
  const fingerprint=createHash("sha256").update(JSON.stringify(a)).digest("hex");
  const db=await pool.connect();
  try {
    await db.query("BEGIN");
    await db.query("SET LOCAL lock_timeout='5s'");
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",["listen:"+owner]);
    check(await directProfile(db,owner,true));
    const prior=(await db.query("SELECT activity_type,metadata,source_session_id FROM public.cognitive_session_index WHERE user_id=$1 AND client_result_id=$2",[owner,key])).rows[0];
    const state=async()=> (await db.query("SELECT *,last_streak_date::text AS day FROM public.listen_closely_user_state WHERE user_id=$1 FOR UPDATE",[owner])).rows[0];
    if(prior){
      check(prior.activity_type==="listen_closely" && prior.metadata?.attemptHash===fingerprint && prior.source_session_id);
      const current=await state();
      await db.query("COMMIT");
      return {attempt:a.attempt,id:prior.source_session_id,state:current,replayed:true};
    }
    const practice=a.item.startsWith("local-listen-");
    const raw=practice ? LISTEN_CLOSELY_FALLBACK_SOUNDSCAPES.find((r:{id:string})=>r.id===a.item)
      :(await db.query("SELECT * FROM public.listen_closely_soundscapes WHERE id=$1",[a.item])).rows[0];
    check(raw && raw.difficulty_tier===a.tier);
    const row=revise(raw);
    check(signature(row)===a.signature);
    const compare=row.mode==="count_compare";
    check(compare ? a.taps.length===0 && (a.abandoned ? a.choice===null :
      [row.target_sound_character,row.second_target_sound_character].includes(a.choice)) :
      a.choice===null && a.taps.every(t=>t<=row.duration_seconds*1000+1000));
    const r=computeListenCloselyResult({soundscape:row,tapTimesMs:a.taps,comparisonChoice:a.choice,
      abandoned:a.abandoned,durationSeconds:row.duration_seconds} as Parameters<typeof computeListenCloselyResult>[0]);
    const score=r.score;
    const speed=r.avg_reaction_time_ms===null?null:Math.max(0,Math.min(100,100-r.avg_reaction_time_ms/row.response_window_ms*100));
    const {id}=(await db.query(`INSERT INTO public.listen_closely_sessions
      (user_id,played_at,soundscape_id,difficulty_tier,mode,target_total,hits,misses,false_positives,
       avg_reaction_time_ms,accuracy_pct,user_comparison_choice,comparison_correct,score,completed,abandoned,duration_seconds)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING id`,
      [owner,a.played,practice?null:a.item,a.tier,row.mode,r.target_total,r.hits,r.misses,r.false_positives,
       r.avg_reaction_time_ms,r.accuracy_pct,a.choice,r.comparison_correct,score,!a.abandoned,a.abandoned,r.duration_seconds])).rows[0];
    await db.query(`INSERT INTO public.cognitive_session_index
      (user_id,activity_type,domain,secondary_domain,difficulty,difficulty_scale,completed,abandoned,score,accuracy_pct,speed_pct,duration_seconds,played_at,language,source,source_table,source_session_id,client_result_id,metadata)
      VALUES ($1,'listen_closely','attention','processing_speed',$2,'tier',$3,$4,$5,$6,$7,$8,$9,$10,'listen_closely','listen_closely_sessions',$11,$12,$13)`,
      [owner,a.tier,!a.abandoned,a.abandoned,score,r.accuracy_pct,speed,r.duration_seconds,a.played,a.language,id,key,
        {mode:"touch",listenMode:row.mode,targetSound:row.target_sound_character,secondTargetSound:row.second_target_sound_character,
         comparisonChoice:a.choice,falsePositives:r.false_positives,contentRevision:revision,practice,attemptHash:fingerprint}]);
    if(!a.abandoned){
      await db.query("INSERT INTO public.listen_closely_user_state(user_id) VALUES ($1) ON CONFLICT DO NOTHING",[owner]);
      const old=await state();
      const local=when-a.offset*60000, today=day(local);
      const current=old.current_tier===a.tier;
      let wins=current?(r.accuracy_pct>=75?old.consecutive_wins+1:0):old.consecutive_wins;
      let losses=current?(r.accuracy_pct<45?old.consecutive_losses+1:0):old.consecutive_losses;
      let tier=old.current_tier, count=old.sessions_at_tier+Number(current);
      if(current && (wins>=3 || losses>=3)){
        tier=Math.min(20,Math.max(1,tier+(wins>=3?1:-1))); wins=losses=count=0;
      }
      const streak=old.day>=today?old.streak_days:old.day===day(local-86400000)?old.streak_days+1:1;
      await db.query(`UPDATE public.listen_closely_user_state SET current_tier=$2,sessions_at_tier=$3,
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
