import { NON_GAME_ACTIVITY_TYPES } from "../../../shared/brainCoachAreas.js";
import { attachTrends, type Evidence } from "./practiceTrend.js";
import type { Pool } from "pg";
import type { CognitiveSessionIndexRow } from "../../../shared/schema.js";
import type { ExerciseResult, ExerciseMode, ExerciseResults } from "../../../shared/exerciseResults.js";
import { noPerformance, participationOnly, synthetic } from "../../../shared/brain-reporting.mjs";
import { thinkKeys } from "../../../shared/thinkTouch.js";

// Select only my own completed exercises. Never read or return answers, audio or transcripts.
export const exerciseQuery = `
with recent as (
  select s.completed_at, not (s.metadata @> '{"fatigue":true}' or s.metadata @> '{"frustration":true}'
      or s.metadata @> '{"technicalStop":true}' or s.metadata @> '{"baselineEligible":false}')
      and coalesce(s.metadata->>'quality','valid')='valid'
      and not exists (select 1 from public.bc_session_steps missing
        where missing.session_id=s.id and not missing.completed) as eligible, s.id, s.mode, s.language, s.channel, s.client_result_id, st.id as step_id,
    st.activity_key, st.level, st.created_at, st.content_version, st.content_item_id,
    st.accuracy_pct::float8 as accuracy
  from public.bc_sessions s join public.bc_session_steps st on st.session_id=s.id
  where s.profile_id=$1 and ($3::timestamptz is null or st.created_at >= $3) and not s.is_synthetic and not s.abandoned
    and s.completed_at is not null and st.completed and s.source <> 'warmup'
    and (s.mode='screen' or (s.mode='voice' and s.metadata->>'voice_api'='v1'))
    and not (s.metadata ?| array['rehearsal','synthetic'])
    and coalesce(s.metadata->>'isSynthetic','false') not in ('true','1')
    and coalesce(s.metadata->>'syntheticFixture','false') not in ('true','1')
    and coalesce(s.metadata->>'is_synthetic','false') not in ('true','1')
  order by st.created_at desc, st.id desc limit $2
)
select r.*, i.scorer_key, i.scorer_version, i.max_points::float8 as expected, d.*
from recent r
left join public.bc_content_items c on r.mode='voice' and c.id=r.content_item_id
  and c.activity_key=r.activity_key and c.content_version=r.content_version
left join bc_editorial.voice_practice_items i on i.id::text=c.payload->>'editorial_item_id'
  and i.activity_key=c.activity_key and i.version=c.content_version and i.engine_level=r.level
left join lateral (
  select bool_and(response_mode is not null and max_points=1 and points in (0,1)) as unit_items,
    count(*)::int as items, bool_or(status='pending_review') as pending,
    bool_and(status='confirmed' and not hint_used and attempt_kind='independent_first'
      and coalesce(response_mode,r.mode)=r.mode and points between 0 and max_points and max_points>0) as valid,
    sum(points)::float8 as points, sum(max_points)::float8 as possible
  from public.bc_step_details where session_id=r.id and step_id=r.step_id
) d on true
order by r.created_at desc, r.step_id desc`;

type Step = {
  completed_at?: Date; eligible?: boolean; unit_items?: boolean;
  id: string; step_id: string; client_result_id: string | null;
  mode: "voice" | "screen"; activity_key: string; level: number; created_at: Date;
  content_version: string | null; content_item_id: string | null; language: string; channel: string;
  accuracy: number | null; scorer_key: string | null; scorer_version: number | null;
  expected: number | null; items: number; pending: boolean | null; valid: boolean | null; points: number | null; possible: number | null;
};
type Fact = { result: ExerciseResult; session: string; match?: string; evidence?: Evidence };
const memory = new Set(["association_memory","memory_match","number_memory","routine_memory","sequence_memory","story_recall","word_recall"]);
const standalone = new Set(["category_sort","dual_task_walk","face_name_match","listen_closely","number_trails","remember_later","spatial_navigator","scent_memory","curious_minds"]);
const nativeAttention = new Set(["dual_task_walk", "listen_closely", "number_trails"]);
const listeningVariants = new Set(["find_it", "oddball", "count_compare"]);
const percent = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 100;

function result(activity: string, mode: ExerciseMode, at: Date, level: number): ExerciseResult {
  return { activity, mode, at: at.toISOString(), level: noPerformance(activity) || !(level > 0) ? null : level,
    metric: participationOnly(activity) ? "participation" : "unscored", value: null, possible: null };
}

function engineFact(s: Step): Fact {
  const row = result(s.activity_key, s.mode === "screen" ? "touch" : "voice", s.created_at, s.level);
  const fact: Fact = { result: row, session: s.id };
  if (noPerformance(row.activity) || s.scorer_key === "engagement_only") {
    row.level = null;
    row.metric = "participation";
  } else if (s.pending) {
    row.metric = "pending";
  } else if (s.mode === "screen") {
    if ((!s.items || s.valid) && percent(s.accuracy)) Object.assign(row, {metric:"percent", value:s.accuracy});
  } else if (s.items && s.valid && s.expected === s.possible && s.scorer_key && s.points != null && s.possible != null &&
      Number.isFinite(s.possible) && s.possible > 0 && s.points >= 0 && s.points <= s.possible) {
    Object.assign(row, {metric:"points", value:s.points, possible:s.possible});
    if (s.scorer_key && s.scorer_version != null && s.content_version && s.content_item_id && s.language) {
      fact.match = JSON.stringify(["voice",s.activity_key,s.language,s.channel,s.level,s.content_item_id,
        s.content_version,s.scorer_key,s.scorer_version,s.items,s.possible]);
      // Voice rotates items. Compare matched task versions, never raw prompt IDs.
      if (s.eligible && s.unit_items && s.completed_at && s.channel && s.items === s.possible &&
          s.scorer_version > 0 && s.level >= 1 && s.level <= 5) {
        fact.evidence = {
          key: JSON.stringify(["voice",s.activity_key,s.language,s.channel,s.level,
            s.content_version,s.scorer_key,s.scorer_version,s.items]),
          time: s.completed_at.getTime(), correct:s.points, possible:s.possible,
        };
      }
    }
  }
  return fact;
}

function standaloneFact(s: CognitiveSessionIndexRow): Fact | null {
  const meta = s.metadata as Record<string, unknown> | null;
  const activity = s.activityType;
  const think = s.source === "think_touch" && thinkKeys.includes(activity);
  if (!think && !(s.source === "memory_game" && memory.has(activity)) &&
      !(s.source === activity && standalone.has(activity))) return null;
  // Older Listen Closely sessions used mode for the sound task, not the input channel.
  const legacyListening = activity === "listen_closely" && typeof meta?.mode === "string" &&
    listeningVariants.has(meta.mode);
  const response = meta?.responseMode ?? meta?.response_mode ?? (legacyListening ? "touch" : meta?.mode);
  if (response != null && !["mixed","voice","audio","touch","screen","keypad"].includes(String(response))) return null;
  const mode = response === "mixed" ? "mixed" : response === "voice" || response === "audio" ? "voice" : "touch";
  // Display only. Keep the stored difficulty in comparison keys and trend eligibility.
  const steps = meta?.steps;
  const staged = activity === "sequence_memory" && s.source === "memory_game" &&
    mode === "touch" && s.difficultyScale === "level" && meta?.sequenceVersion === 1 &&
    typeof steps === "number" && Number.isInteger(steps) && steps >= 3 && steps <= 8 &&
    s.difficulty === 1 + 3 * (steps - 3);
  const row = result(activity, mode, s.playedAt, staged ? steps - 2 : s.difficulty);
  const fact: Fact = { result: row, session:s.id };
  if (noPerformance(activity)) return fact;
  const accuracy = s.accuracyPct == null || !String(s.accuracyPct).trim() ? null : Number(s.accuracyPct);
  const eligible = s.difficultyScale === "level" && Number.isInteger(s.difficulty) && s.difficulty > 0 &&
    !meta?.fatigue && !meta?.frustration && !meta?.technicalStop && !meta?.hintUsed &&
    !meta?.hintsUsed && !meta?.assisted && !meta?.voiceAssisted && meta?.baselineEligible !== false &&
    (meta?.quality == null || meta.quality === "valid");
  if (mode === "touch" && nativeAttention.has(activity) && typeof s.score === "number" &&
      Number.isInteger(s.score) && s.score >= 0 && s.score <= 1000) {
    // The game awards points for speed or other factors. Accuracy is independent.
    Object.assign(row, {metric:"points", value:s.score, possible:1000});
    if (percent(accuracy)) row.accuracyPct = accuracy;
  } else if (think) {
    if (mode === "touch" && s.score != null && Number.isInteger(s.score) && s.score >= 0 && s.score <= 5 &&
        meta?.total === 5 && meta.correct === s.score && accuracy === s.score * 20) {
      Object.assign(row, {metric:"points", value:s.score, possible:5});
      if (meta.contentId && meta.contentVersion && s.language && s.clientResultId?.startsWith("think-touch:")) {
        fact.match = JSON.stringify(["think-touch-v1",activity,s.language,s.difficulty,meta.contentId,meta.contentVersion,5]);
        if (eligible && s.difficulty <= 5 && meta.mode === "touch" && typeof meta.contentVersion === "string")
          fact.evidence = { key: JSON.stringify(["think-touch-v1",activity,s.language,s.difficulty,meta.contentVersion]),
            time:s.playedAt.getTime(), correct:s.score, possible:5 };
      }
    }
  } else if (percent(accuracy)) {
    // A percentage can be composite. Compare only documented, internally consistent rounds.
    Object.assign(row, {metric:"percent", value:accuracy});
    const forward = activity === "number_memory" && meta?.roundVersion === "number_memory_forward_v1" &&
      meta.roundCount === 1 && meta.responseMode === "keypad" && meta.presentationMode === "visual" &&
      meta.totalDigitCount === s.difficulty + 2 && s.difficulty >= 1 && s.difficulty <= 6;
    const sequence = activity === "sequence_memory" && meta?.sequenceVersion === 1 && typeof meta.reverse === "boolean";
    const count = forward ? meta.totalDigitCount : meta?.steps;
    const correct = forward ? meta.correctDigitCount : meta?.correctCount;
    if ((forward || sequence) && mode === "touch" && s.clientResultId && s.language && s.score === accuracy &&
        typeof count === "number" && Number.isSafeInteger(count) && count > 0 &&
        typeof correct === "number" && Number.isSafeInteger(correct) && correct >= 0 && correct <= count &&
        Math.round(correct / count * 100) === accuracy) {
      fact.match = JSON.stringify(["memory-touch-v1",activity,s.language,s.difficulty,count,sequence && meta.reverse]);
      // Sequence stages 3–8 persist as levels 1, 4, 7, 10, 13, 16 (sequenceProgress.ts).
      const validStage = forward || (sequence && count >= 3 && count <= 8 && s.difficulty === 1 + (count - 3) * 3);
      if (eligible && validStage) fact.evidence = { key:fact.match, time:s.playedAt.getTime(), correct, possible:count };
    }
  }
  return fact;
}

type VoiceSummary = {
  sourceSessionId?: string | null; userId?: string; playedAt?: Date | string | null;
  completed?: boolean | null; abandoned?: boolean | null; source?: string | null;
};

export function projectExercises(steps: Step[], sessions: CognitiveSessionIndexRow[], owner: string, limit: number, now = Date.now(), partial = false, history?: VoiceSummary[]): ExerciseResults {
  const facts: Fact[] = [];
  const seen = new Set<string>();
  const engineIds = new Set<string>();
  const clientIds = new Set<string>();
  for (const step of steps.slice(0,limit)) {
    if (seen.has(step.step_id)) continue;
    seen.add(step.step_id);
    engineIds.add(step.id);
    if (step.client_result_id) clientIds.add(step.client_result_id);
    facts.push(engineFact(step));
  }
  const standaloneIds = new Set<string>();
  for (const s of sessions) {
    const sourceId = s.sourceSessionId && JSON.stringify([s.sourceTable ?? s.source,s.sourceSessionId]);
    if (standaloneIds.has(s.id) || (sourceId && standaloneIds.has(sourceId))) continue;
    if (s.userId !== owner || synthetic(s) || NON_GAME_ACTIVITY_TYPES.has(s.activityType) ||
        (!history && (!s.completed || s.abandoned)) ||
        s.sourceTable === "bc_sessions" || s.sourceTable === "bc_session_steps" ||
        (s.sourceSessionId && (engineIds.has(s.sourceSessionId) || seen.has(s.sourceSessionId))) ||
        (s.clientResultId && clientIds.has(s.clientResultId))) continue;
    let fact = standaloneFact(s);
    if (!fact && !history) continue;
    // Unfinished sessions never supply a score, evidence or a comparable round.
    if (!fact || !s.completed || s.abandoned) {
      const metadata = s.metadata as Record<string, unknown> | null;
      const response = metadata?.responseMode ?? metadata?.response_mode ?? metadata?.mode;
      const mode = response === "mixed" ? "mixed" : response === "voice" || response === "audio" ||
        s.source === "voice" || s.source === "voice_program" ? "voice" : "touch";
      const level = s.difficultyScale === "level" || s.difficultyScale === "tier" ? s.difficulty : 0;
      const row = result(s.activityType, fact?.result.mode ?? mode, s.playedAt, fact?.result.level ?? level);
      if (!s.completed || s.abandoned) Object.assign(row, { incomplete:true, metric:"unscored" });
      fact = { result:row, session:s.id };
    } else if (history && s.source === "think_touch" && fact.result.metric === "points") {
      fact.result.accuracyPct = Number(s.accuracyPct);
    }
    standaloneIds.add(s.id);
    if (sourceId) standaloneIds.add(sourceId);
    if (s.clientResultId) clientIds.add(s.clientResultId);
    facts.push(fact);
  }
  // A voice session can contain several exercises. Show its summary only
  // when no exercise in this projection already represents it.
  for (const voice of history ?? []) {
    const id = voice.sourceSessionId;
    if (!id || voice.userId !== owner || voice.source !== "voice_program" || !voice.playedAt ||
        engineIds.has(id) || synthetic(voice)) continue;
    const at = new Date(voice.playedAt);
    if (!Number.isFinite(at.getTime())) continue;
    const row = result("voice_practice","voice",at,0);
    if (!voice.completed || voice.abandoned) row.incomplete = true;
    facts.push({result:row, session:id});
    engineIds.add(id);
  }
  facts.sort((a,b) => a.result.at.localeCompare(b.result.at));
  const prior = new Map<string,Fact>();
  for (const fact of facts) {
    if (!fact.match) continue;
    const last = prior.get(fact.match);
    if (last && last.session !== fact.session && last.result.at < fact.result.at && last.result.value != null) {
      fact.result.previous = {at:last.result.at, value:last.result.value};
    }
    prior.set(fact.match,fact);
  }
  const truncated = partial || (history?.length ?? 0) >= limit || steps.length > limit || sessions.length >= limit;
  if (!truncated) attachTrends(facts, now);
  return {rows:facts.reverse().map(f=>f.result),truncated};
}

export async function personalExercises(pool: Pool, owner: string, sessions: CognitiveSessionIndexRow[], limit: number, since?: Date, history?: VoiceSummary[]) {
  // A selected family profile cannot grant access to this personal-only projection.
  const scope = await pool.query(`select 1 from public.users u where u.id=$1
    and (u.active_profile_id is null or u.active_profile_id=$1)
    and not exists (select 1 from public.profile_memberships m where m.user_id=u.id and m.profile_id=u.id
      and (m.role <> 'elder' or m.status <> 'active'))`, [owner]);
  if (!scope.rows.length) return null;
  const {rows} = await pool.query<Step>(exerciseQuery,[owner,limit+1,since ?? null]);
  return projectExercises(rows,sessions,owner,limit,Date.now(),Boolean(since),history);
}
