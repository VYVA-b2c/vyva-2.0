import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import type { Pool } from "pg";
import { PostgresBrainCoachStorage } from "./storage/postgresStorage.js";
import { scoreStep } from "./core/scoring/index.js";

// These adapters compare direct B2C rounds only. No session, history or level writer.
const activity = z.enum(["sequence_memory","dual_task_walk","number_trails"]);
type Key = z.infer<typeof activity>;
const policies = {
  sequence_memory: { flag:"SEQUENCE", legacy:"v2.sequence.steps-mistakes-time.v1", engine:"shared.sequence.position.v1", path:"memory_game", id:"variantId" },
  dual_task_walk: { flag:"DUAL", legacy:"v2.dual.serial-f1-bonus.v1", engine:"shared.dual.serial-net-repeat.v1", path:"dual_task_walk", id:"sequenceId" },
  number_trails: { flag:"TRAILS", legacy:"v2.trails.completion-speed.v1", engine:"shared.trails.completion-time-errors.v1", path:"number_trails", id:"configId" },
} as const;
const id = z.string().min(1).max(128);
const level = z.number().int().min(1).max(20);
const locale = z.enum(["en","es","de","fr","pt"]);
const request = z.strictObject({ activity, mode:z.literal("touch"), localId:id, level, locale, challenge:z.unknown() });
const mapping = z.strictObject({ localId:id, level, sharedLevel:z.number().int().min(1).max(5).optional(), locale, itemId:id, version:id, digest:z.string().regex(/^[0-9a-f]{64}$/) });
const config = z.strictObject({ members:z.array(id).min(1), pairs:z.array(mapping).min(1) });
const claim = z.strictObject({ activity, pair:mapping, expires:z.number().int() });
const proof = z.strictObject({ ticket:z.string().max(2048), raw:z.unknown() });
const token = z.string().min(1).max(48);
const integer = z.number().int();
const node = z.object({ label:token, x:z.number().min(0).max(1), y:z.number().min(0).max(1) });
const tiles = z.array(z.object({ id:token, emoji:token, color:token })).length(4);
const sequence = z.array(token).min(1).max(32);
const sortedJSON = (value:unknown):string => JSON.stringify(value, (_k,v) =>
  v && typeof v==="object" && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])) : v);
function assert(ok:unknown):asserts ok { if (!ok) throw Error("Unavailable comparison"); }

export function challengeFor(key:Key, payload:Record<string,unknown>, params:Record<string,unknown>) {
  if (key==="sequence_memory") {
    const set=tiles.parse(payload.tiles);
    const order=sequence.parse(payload.sequence);
    assert(new Set(set.map(t=>t.id)).size===4 && order.every(x=>set.some(t=>t.id===x)));
    if (payload.tempoMs!==undefined && payload.tempo_ms!==undefined) assert(payload.tempoMs===payload.tempo_ms);
    return { tiles:set, sequence:order, reverse:z.boolean().parse(payload.reverse),
      tempoMs:integer.min(680).max(1200).parse(payload.tempoMs ?? payload.tempo_ms) };
  }
  if (key==="dual_task_walk") {
    const start=integer.parse(payload.start_number);
    const symbols=z.array(token).min(2).max(256).parse(payload.symbol_stream);
    const keys=z.array(integer).min(1).max(100).parse(payload.expected_answers);
    const matches=symbols.flatMap((symbol,i)=>i>0 && symbols[i-1]===symbol?[i]:[]);
    assert(keys.every((n,i)=>n===start-7*(i+1)) && matches.length && isDeepStrictEqual(matches,payload.match_indices));
    // Never send the engine's private answer arrays to the browser.
    return { start_number:start, symbol_stream:symbols, answer_count:keys.length,
      round_duration_ms:integer.min(1000).max(180000).parse(params.round_duration_ms) };
  }
  const nodes=z.array(node).min(2).max(100).parse(payload.nodes);
  assert(new Set(nodes.map(n=>n.label)).size===nodes.length);
  assert(new Set(nodes.map(n=>[n.x,n.y].join(","))).size===nodes.length);
  return { nodes, trail_type:z.enum(["numeric","alternating"]).parse(params.trail_type),
    par_time_seconds:z.number().positive().max(600).parse(params.par_time_seconds) };
}

export function reviewDigest(key:Key, challenge:unknown) {
  return createHash("sha256").update(sortedJSON([key,challenge])).digest("hex");
}

type Round = { activityType:string; completed:boolean; abandoned:boolean; source:string; language:string;
  sourceTable?:string|null; sourceSessionId?:string|null; clientResultId?:string|null;
  difficulty:number; difficultyScale:string; score:number; accuracyPct?:number|null; metadata:Record<string,unknown> };
type Item = { payload:Record<string,unknown>; params:Record<string,unknown> };
// Imported Dual items keep their original sequence ID. Tier and engine level differ.
export function checkDualBank(tier:number, sharedLevel:number, {payload,params}:Item) {
  const count=[10,12,14,16,18,20,22,25,28,30][tier-1] ?? (tier>=11 && tier<=20 ? 30 : 0);
  const symbols=z.array(z.enum(["▲","●","★","■","♦"])).length(count).parse(payload.symbol_stream);
  const limits=z.object({min:integer,max:integer}).parse(params.symbol_count);
  const [min,max]=[[10,12],[14,16],[18,20],[22,25],[28,30]][sharedLevel-1] ?? [0,0];
  assert(count && min && min===limits.min && max===limits.max && symbols.length>=min && symbols.length<=max);
  assert(Array.isArray(payload.expected_answers) && payload.expected_answers.length===sharedLevel+3);
}
function grade(key:Key, item:Item, round:Round, input:unknown) {
  const { payload, params }=item;
  let raw:unknown;
  let limitations:string[]=[];
  let attempts=1;
  if (key==="sequence_memory") {
    const { runs }=z.strictObject({runs:z.array(sequence).min(1).max(32)}).parse(input);
    const expected=sequence.parse(payload.sequence);
    if (payload.reverse===true) expected.reverse();
    const valid=tiles.parse(payload.tiles).map(t=>t.id);
    let mistakes=0;
    for (const [i,run] of runs.entries()) {
      assert(run.length<=expected.length && run.every(x=>valid.includes(x)));
      const miss=run.findIndex((x,n)=>expected[n]!==x);
      if (i===runs.length-1) assert(miss===-1 && run.length===expected.length);
      else if (miss!==-1) { assert(miss===run.length-1); mistakes++; }
      else assert(run.length<expected.length); // voluntary watch-again
    }
    assert(mistakes===round.metadata.mistakes);
    attempts=runs.length;
    if (attempts>1) limitations=["restart_or_replay","terminal_run_only","exclude_from_parity"];
    raw={taps:runs[runs.length-1]};
  } else if (key==="dual_task_walk") {
    const stream=payload.symbol_stream as string[];
    const count=(payload.expected_answers as number[]).length;
    const dual=z.strictObject({serial_answers:z.array(integer).length(count),
      match_taps:z.array(integer.min(0).max(stream.length-1)).max(stream.length)}).parse(input);
    assert(dual.match_taps.every((v,i,a)=>i===0 || v>a[i-1]!));
    const targets=payload.match_indices as number[];
    const hits=dual.match_taps.filter(i=>targets.includes(i)).length;
    const correct=dual.serial_answers.filter((n,i)=>n===(payload.expected_answers as number[])[i]).length;
    assert(round.metadata.serial7sAttempts===count && round.metadata.serial7sCorrect===correct &&
      round.metadata.tapHits===hits && round.metadata.tapFalsePositives===dual.match_taps.length-hits &&
      round.metadata.tapMisses===targets.length-hits);
    // Check the existing mobile formula independently before trusting paired metadata.
    const fp=dual.match_taps.length-hits;
    const precision=hits/Math.max(1,hits+fp), recall=hits/targets.length;
    const f1=2*precision*recall/Math.max(0.001,precision+recall);
    const serialPct=Math.round(correct/count*10000)/100;
    const tapPct=Math.round(f1*10000)/100;
    assert(round.score===Math.round(correct/count*400+f1*400+200) &&
      round.accuracyPct===Math.round((serialPct+tapPct)/2*100)/100);
    raw=dual;
  } else {
    const count=(payload.nodes as unknown[]).length;
    const trail=z.strictObject({taps:z.array(integer.min(0).max(count-1)).min(count).max(512),
      completion_time_ms:integer.min(1).max(3600000)}).parse(input);
    let next=0;
    for(const tap of trail.taps) { assert(next<count); if(tap===next) next++; }
    assert(next===count && round.metadata.errors===trail.taps.length-count &&
      round.metadata.nodesTotal===count && round.metadata.nodesCorrect===count &&
      round.metadata.parTimeMs===Number(params.par_time_seconds)*1000 && round.metadata.trailType===params.trail_type);
    raw=trail;
  }
  const verdict=scoreStep({activityKey:key,payload,params,assets:[],language:round.language,raw});
  assert(verdict.accuracyPct!==null && verdict.score!==null);
  const policy=policies[key];
  const trailV2 = key==="number_trails" && round.metadata.trailScoreVersion===2;
  return {
    schema:"attention.paired.v1", status:"scored", mode:"touch", activity:key,
    purpose:"review_only", progressionSource:"mobile", attempts, limitations,
    mobile:{metric:trailV2?"v2.trails.tap-speed.v2":policy.legacy,accuracyMetric:trailV2?"v2.trails.tap-accuracy.v2":{
      sequence_memory:"v2.sequence.steps-over-steps-plus-mistakes.v1",
      dual_task_walk:"v2.dual.mean-serial-f1.v1",
      number_trails:"v2.trails.mean-completion-speed.v1",
    }[key],points:round.score,accuracyPct:round.accuracyPct??null},
    shared:{metric:policy.engine,accuracyMetric:key==="number_trails"?"shared.trails.completion.v1":policy.engine,
      osMetric:"os.shared-v1.accuracy-ratio.d85d896",scorePct:verdict.score,accuracyPct:verdict.accuracyPct,
      osReportedRatio:verdict.accuracyPct/100},
    accuracyDiffers:round.accuracyPct!==verdict.accuracyPct,
  };
}

export function pairedAttention(pool:Pool,env:NodeJS.ProcessEnv=process.env) {
  const storage=new PostgresBrainCoachStorage(pool);
  function settings(key:Key,owner:string) {
    const secret=env.BC_ATTENTION_REVIEW_SECRET;
    assert(secret && secret.length>=32);
    const value=env["BC_ATTENTION_"+policies[key].flag+"_REVIEW"];
    assert(value);
    const options=config.parse(JSON.parse(value));
    assert(options.members.includes(owner));
    return {secret,pairs:options.pairs};
  }
  async function resolve(owner:string,key:Key,pair:z.infer<typeof mapping>) {
    assert(key==="sequence_memory" || pair.locale==="en");
    const self=await pool.query(`select 1 from public.users u join public.profiles p on p.id=u.active_profile_id
      where u.id=$1 and p.id=u.id and not exists(select 1 from public.profile_memberships m
        where m.user_id=u.id and m.profile_id=p.id and m.status='active' and m.role<>'elder')`,[owner]);
    assert(self.rows.length===1);
    const sharedLevel=key==="dual_task_walk" ? pair.sharedLevel : pair.level;
    assert(sharedLevel && (key==="dual_task_walk" ? pair.itemId===pair.localId : pair.sharedLevel===undefined));
    const [member,def,items,params]=await Promise.all([storage.getMemberContext(owner),storage.getActivity(key),
      storage.listContentItems(key,sharedLevel,pair.locale),storage.getLevelParams(key,sharedLevel)]);
    assert(member?.hasScreen && def?.isActive && def.supportsScreen && def.area==="focus");
    const item=items.find(i=>i.id===pair.itemId && i.contentVersion===pair.version && i.activityKey===key &&
      i.isActive && i.level===sharedLevel && i.language===pair.locale);
    assert(item);
    if (key==="dual_task_walk") checkDualBank(pair.level,sharedLevel,{payload:item.payload,params});
    const challenge=challengeFor(key,item.payload,params);
    assert(reviewDigest(key,challenge)===pair.digest);
    return {challenge,payload:item.payload,params};
  }
  function sign(secret:string,owner:string,body:string) {
    return createHmac("sha256",secret).update(JSON.stringify(["b2c:attention:touch:review:v1",owner,body])).digest("base64url");
  }
  async function prepare(owner:string,body:unknown) {
    const q=request.parse(body);
    const {secret,pairs}=settings(q.activity,owner);
    const matches=pairs.filter(p=>p.level===q.level && p.locale===q.locale && p.localId===q.localId);
    assert(matches.length===1);
    const pair=matches[0]!;
    const {challenge}=await resolve(owner,q.activity,pair);
    assert(isDeepStrictEqual(challenge,q.challenge));
    const data=Buffer.from(JSON.stringify({activity:q.activity,pair,expires:Date.now()+30*60000})).toString("base64url");
    return {ticket:data+"."+sign(secret,owner,data),challenge};
  }
  async function compare(owner:string,round:Round,body:unknown) {
    const key=activity.parse(round.activityType);
    const {secret,pairs}=settings(key,owner);
    const evidence=proof.parse(body);
    const [data,signature,...extra]=evidence.ticket.split(".");
    assert(data && signature && !extra.length);
    const actual=Buffer.from(signature),expected=Buffer.from(sign(secret,owner,data));
    assert(actual.length===expected.length && timingSafeEqual(actual,expected));
    const {activity:bound,pair,expires}=claim.parse(JSON.parse(Buffer.from(data,"base64url").toString()));
    assert(bound===key && expires>Date.now() && pairs.some(p=>isDeepStrictEqual(p,pair)));
    assert(round.completed && !round.abandoned && round.source===policies[key].path &&
      round.difficultyScale===(key==="sequence_memory"?"level":"tier") &&
      round.language===pair.locale && round.difficulty===pair.level && round.metadata[policies[key].id]===pair.localId);
    // The native writer runs first. Never attach a comparison to a missing,
    // abandoned, unrelated or differently scoped receipt.
    if (key==="sequence_memory") {
      assert(round.clientResultId && !round.sourceSessionId && !round.sourceTable);
    } else {
      assert(round.sourceSessionId);
      const dual=key==="dual_task_walk";
      assert(round.sourceTable===(dual?"dual_task_sessions":"number_trails_sessions"));
      const sql=dual
        ? `select 1 from public.dual_task_sessions where id=$1 and user_id=$2 and sequence_id=$3
           and difficulty_tier=$4 and dual_task_score=$5
           and serial7s_attempts=$6 and serial7s_correct=$7 and tap_hits=$8 and tap_misses=$9
           and tap_false_positives=$10 and completed and not abandoned`
        : `select 1 from public.number_trails_sessions where id=$1 and user_id=$2 and config_id=$3
           and difficulty_tier=$4 and score=$5 and completed and not abandoned
           and completion_time_ms=$6 and errors=$7`;
      const args=[round.sourceSessionId,owner,pair.localId,pair.level,round.score];
      if (dual) {
        for (const field of ["serial7sAttempts","serial7sCorrect","tapHits","tapMisses","tapFalsePositives"])
          args.push(integer.parse(round.metadata[field]));
      } else {
        const t=z.object({completion_time_ms:integer}).parse(evidence.raw);
        args.push(t.completion_time_ms,integer.parse(round.metadata.errors));
      }
      assert((await pool.query(sql,args)).rows.length===1);
    }
    const item=await resolve(owner,key,pair);
    return {...grade(key,item,round,evidence.raw),itemId:pair.itemId,contentVersion:pair.version,
      ...(key==="dual_task_walk" ? {mobileTier:pair.level,sharedLevel:pair.sharedLevel} : {}),
      challengeDigest:pair.digest,locale:pair.locale,level:pair.level};
  }
  return {prepare,compare};
}
