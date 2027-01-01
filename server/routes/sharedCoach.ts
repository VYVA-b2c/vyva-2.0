import { wellbeingKeys, wellbeingSlot } from "./wellbeingInventory.js";
import {memorySpan,eligible,present,grade} from "./memoryScheduled.js";
import { createHmac, timingSafeEqual, randomInt } from "node:crypto";
import type { Request, Response } from "express";
import { pool } from "../db.js";
import { createBrainCoachEngine } from "../lib/brainCoach/index.js";
import { scoreStep, hasScorer } from "../lib/brainCoach/core/scoring/index.js";
import { ACTIVE_VOICE_QUESTION_SQL, market, publicStep, VoiceSessions } from "../lib/brainCoach/voiceSessions.js";
import { consoleWording } from "../lib/brainCoach/consoleWording.js";
import { redactPayload } from "../lib/brainCoach/publicPayload.js";

// The catalogue is used for per-member exposure fingerprints only. Pinning
// and scoring still use the complete original row. A new source ID, label
// for the difficulty band or a change of pace cannot refresh a puzzle.
export function exposurePayload(activity: string, payload: Record<string, unknown>) {
  if (activity === "memory_match" && Array.isArray(payload.pair_items)) {
    const cards = payload.pair_items.map(card =>
      JSON.stringify([card.visual ?? card.emoji, payload.show_labels === false ? null : card.label])
    ).sort();
    return { cards };
  }
  if (activity === "word_recall" && Array.isArray(payload.words)) {
    const words = [...payload.words];
    if (payload.challenge_kind !== "order" && payload.challenge_kind !== "first") words.sort();
    return { words, challenge_kind: payload.challenge_kind };
  }
  if (activity === "sequence_memory" && Array.isArray(payload.sequence)) {
    return { sequence: payload.sequence, reverse: payload.reverse === true };
  }
  return redactPayload(activity, payload);
}

// Stateless content and scoring only. No consumer profiles, sessions or enrolment writes.
const touch = new Set("breath_garden curious_minds_touch scent_memory number_trails face_name_match memory_match number_memory association_memory story_recall spatial_navigator word_recall sequence_memory category_sort remember_later listen_closely dual_task_walk".split(" "));
const voice = new Set("reverse_digits immediate_story_recall word_order target_count opposites instruction_follow odd_one_out number_sequence remaining_items spoken_riddles curious_minds".split(" "));

/** A reviewed answer for only the question that has just been scored. */
export function reviewedAnswer(key: Record<string, unknown>, scorer: string, detailKey: string): string | undefined {
  let answer: unknown;
  if (scorer === "accepted_phrase") answer = key.primary;
  else if (scorer === "numeric_match") answer = key.number;
  else if (scorer === "spoken_count") answer = key.count;
  else if (scorer === "ordered_tokens" && Array.isArray(key.sequence) && key.sequence.length &&
      key.sequence.every(value => /^[0-9]$/.test(String(value)))) answer = key.sequence.join(", ");
  else if (scorer === "role_responses" && Array.isArray(key.details)) {
    const detail = key.details.find(value => value && typeof value === "object" && value.id === detailKey);
    answer = Array.isArray(detail?.variants) ? detail.variants[0] : undefined;
  }
  if (typeof answer === "number" && Number.isSafeInteger(answer)) answer = String(answer);
  return typeof answer === "string" && answer.trim() && answer.length <= 160 && !/[\r\n]/.test(answer)
    ? answer.trim() : undefined;
}

export async function sharedCoach(req: Request, res: Response) {
  res.set("Cache-Control", "no-store");
  const key = process.env.BRAIN_COACH_ENGINE_SECRET;
  const stamp = req.get("x-coach-time") ?? "";
  const sig = req.get("x-coach-signature") ?? "";
  if (process.env.BRAIN_COACH_ENGINE_ENABLED !== "true" || !key || key.length < 32 ||
      !/^\d{13}$/.test(stamp) || Math.abs(Date.now()-Number(stamp)) > 30000 ||
      !/^[a-f0-9]{64}$/.test(sig) || !req.body ||
      !timingSafeEqual(Buffer.from(sig,"hex"), createHmac("sha256",key)
        .update("shared-coach/v1\n"+stamp+"\n"+JSON.stringify(req.body)).digest())) {
    return res.sendStatus(403);
  }
  const { action, mode, language, slots, reviewAnswer } = req.body;
  if (!["check","prepare","score","catalog","pin","demand"].includes(action) || !["touch","voice"].includes(mode) ||
      !["en","de","fr","es","pt"].includes(language) || !Array.isArray(slots) ||
      !slots.length || slots.length > 50 || JSON.stringify(req.body).length>65536) return res.sendStatus(400);
  if (action==="catalog" && (slots.length>11 || new Set(slots.map(s=>s?.activity)).size!==slots.length))
    return res.sendStatus(400);
  const approved = new Set((process.env.BRAIN_COACH_ENGINE_ACTIVITIES ?? "").split(",").map(k=>k.trim()));
  const storage = createBrainCoachEngine(pool).storage;
  const scoring = action === "score";
  const pinned = scoring || action === "pin";
  const output = [];
  try {
    for (const [index,slot] of slots.entries()) {
      const {activity,level,id,version,raw} = slot;
      if (!approved.has(activity) || !(mode==="touch"?touch:voice).has(activity) || !Number.isInteger(level) || level<1 || level>5 ||
          (pinned && (typeof id!=="string" || typeof version!=="string"))) throw Error();
      const span=memorySpan(activity);
      if(span && (process.env.BC_MEMORY_SCHEDULED!=="true"||mode!=="touch"||language!=="en"||level!==2))throw Error();
      const entry = {activity,level};
      if (mode==="touch" && wellbeingKeys.has(activity)) {
        // Manual synthetic tour only. Retain the signed engine allowlist and registry checks.
        if (slots.length!==1 || action!=="prepare" || level!==1 || language!=="en") throw Error();
        const definition=await storage.getActivity(activity);
        if (!definition?.isActive || !definition.supportsScreen) throw Error();
        output.push(await wellbeingSlot(async (sql,args)=>(await pool.query(sql,args)).rows,language,slot,action,index));
        continue;
      }
      if(action==="demand"){
        const {stock,remaining}=slot;
        if(!Number.isSafeInteger(stock)||!Number.isInteger(remaining)||remaining<0||remaining>=100||remaining>stock)throw Error();
        await pool.query(`insert into bc_editorial.refill_demand(activity,lang,lvl,stock,remaining)
          values($1,$2,$3,$4,$5) on conflict(activity,lang,lvl) do update set
          stock=excluded.stock,remaining=excluded.remaining,requested_at=now()
          where refill_demand.stock<>excluded.stock or refill_demand.remaining>excluded.remaining`,
          [activity,language,level,stock,remaining]);
        output.push(entry);
        continue;
      }
      const paged=action==="catalog"&&req.body.paged===true;
      const after=paged?slot.after??null:null;
      const pageSize=mode==="touch"?Math.max(32,Math.floor(420/slots.length)):300;
      if (mode==="voice") {
        const locale = market(language);
        // Only the signed server can request inventory. Do not return answer keys.
        if (action==="catalog") {
          const rows = (await pool.query(ACTIVE_VOICE_QUESTION_SQL +
            "and c.activity_key=$2 and c.level=$3 and ($4::uuid is null or c.id>$4) order by c.id limit $5", [locale,activity,level,after,paged?pageSize+1:null])).rows;
          if(paged&&rows.length>pageSize){
            rows.pop();
            Object.assign(entry,{next:rows[rows.length-1].id});
          }
          output.push({...entry,candidates:rows.map(row=>({
            id:row.id,version:row.content_version,payload:{prompt:row.prompt}
          }))});
          continue;
        }
        const q = (await pool.query(ACTIVE_VOICE_QUESTION_SQL +
          "and c.activity_key=$2 and c.level=$3 and ($4::text is null or c.id::text=$4) order by random() limit 1",
          [locale,activity,level,pinned?id:null])).rows[0];
        // Engagement-only prompts may be checked and prepared, but never sent
        // through a performance scorer. The caller records participation only.
        if (!q || (pinned && version!==q.content_version) || (scoring && q.scorer_key==="engagement_only")) throw Error();
        if (action==="check") output.push(entry);
        else if (!scoring) output.push(publicStep(q,index,locale,consoleWording));
        else {
          const client = await pool.connect();
          try {
            const details = await new VoiceSessions(pool).score(client,q,{raw_response:raw},{unclearChoices:true});
            const confirmed = details.filter(d=>d.status==="confirmed");
            // Only a signed, explicit request for one scored voice answer may
            // receive its solution. Never expose it during preparation or pinning.
            let solution: string | undefined;
            if (reviewAnswer === true && confirmed.length === 1 && (confirmed[0].points===0 || activity==="spoken_riddles")) {
              const answerKey = (await client.query(
                "select answer_key from bc_editorial.voice_practice_items where id=$1 and version=$2",
                [q.editorial_id, version])).rows[0]?.answer_key;
              if (answerKey && typeof answerKey === "object") solution = reviewedAnswer(answerKey,q.scorer_key,confirmed[0].detail_key);
            }
            output.push({...entry,id,version,correct:confirmed.reduce((n,d)=>n+d.points,0),possible:confirmed.length,
              ...(solution ? { reviewAnswer: solution } : {})});
          } finally { client.release(); }
        }
        continue;
      }
      const def = await storage.getActivity(activity);
      if (!def?.isActive || !def.supportsScreen || (!span&&!hasScorer(activity))) throw Error();
      const band=span?Math.ceil(level/span):level;
      const items=(await storage.listContentItems(activity,band,language)).filter(item=>!span||eligible(activity,item,language,level));
      if (action==="catalog") {
        if(paged){
          items.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
          if(after)items.splice(0,items.filter(i=>i.id<=after).length);
          if(items.length>pageSize){
            items.length=pageSize;
            Object.assign(entry,{next:items[pageSize-1].id});
          }
        }
        output.push({...entry,candidates:items.map(item=>({
          id:item.id,version:item.contentVersion,payload:activity==="number_memory"?{digits:item.payload.digits}:span?{exposure:item.payload.exposure}:exposurePayload(activity,item.payload)
        }))});
        continue;
      }
      const item = pinned ? items.find(i=>i.id===id && i.contentVersion===version) :
        items.length ? items[randomInt(items.length)] : undefined;
      if (!item) throw Error();
      const params = await storage.getLevelParams(activity,band);
      const assetIds = [item.payload.persona_ids,item.payload.card_ids].flatMap(a=>
        Array.isArray(a) ? a.filter((v): v is string=>typeof v==="string") : []);
      const assets = assetIds.length ? await storage.listContentAssets([...new Set(assetIds)]) : [];
      if (new Set(assetIds).size !== assets.length) throw Error();
      if (action==="check") output.push(entry);
      else if (!scoring) output.push({step_index:index,activity_key:activity,area:def.area,level,params,completed:false,
        content:{id:item.id,content_version:item.contentVersion,language:item.language,payload:span?present(item):redactPayload(activity,item.payload)},
        assets:assets.map(({id,kind,attributes,labels})=>({id,kind,attributes,labels}))});
      else {
        const result = span?grade(item,raw):scoreStep({activityKey:activity,payload:item.payload,assets,params,language,raw});
        // Remember Later's accuracy covers intentions alone. Its server score
        // also credits the concurrent target taps, net of false alarms.
        const points = ["remember_later","listen_closely"].includes(activity) ? result.score ?? result.accuracyPct : result.accuracyPct;
        // Preserve the legacy efficiency points for older clients. Updated clients
        // store the composite separately from the efficiency used for leveling.
        output.push({...entry,id,version,correct:points ?? 0,possible:points===null ? 0 : 100,
          ...(activity === "memory_match" && result.score !== null ? { compositeScore: result.score } : {})});
      }
    }
    return res.json({slots:output});
  } catch {
    return res.status(422).json({error:"Requested activity, content version or response unavailable"});
  }
}
