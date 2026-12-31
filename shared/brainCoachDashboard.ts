/**
 * Brain Coach voice dashboard — pure definitions and metric maths.
 *
 * Nothing here touches a database, the clock (callers pass `now`) or a request,
 * so every headline number can be unit-tested against its documented rule.
 * See docs/brain-coach-dashboard/metric-dictionary.md.
 */

// ───────────────────────── agreed voice categories ─────────────────────────

export const VOICE_CATEGORIES = ["memory", "focus", "logic", "growth"] as const;
export type VoiceCategory = (typeof VOICE_CATEGORIES)[number];

export interface VoiceActivityDef {
  key: string;
  label: string;
  category: VoiceCategory;
  /** Curious Minds is participation-only: accuracy is not applicable. */
  scored: boolean;
}

/** Keys match bc_editorial.voice_activity_categories in Development. */
export const VOICE_ACTIVITIES: readonly VoiceActivityDef[] = [
  { key: "reverse_digits", label: "Reverse Digits", category: "memory", scored: true },
  { key: "immediate_story_recall", label: "Immediate Story Recall", category: "memory", scored: true },
  { key: "word_order", label: "Word Position", category: "memory", scored: true },
  { key: "target_count", label: "Target Counting", category: "focus", scored: true },
  { key: "spoken_riddles", label: "Spoken Riddles", category: "logic", scored: true },
  { key: "number_sequence", label: "Number Sequences", category: "logic", scored: true },
  { key: "remaining_items", label: "Remaining-Item Arithmetic", category: "logic", scored: true },
  { key: "opposites", label: "Opposites", category: "logic", scored: true },
  { key: "curious_minds", label: "Curious Minds", category: "growth", scored: false },
  // Registered inactive by migration 0133 and not yet promoted, so nothing
  // renders them today. They are listed anyway because `activityLabel()` falls
  // back to the raw key and `categoryOf()` returns null for anything missing
  // here — so the moment they are referenced, a gap would surface as
  // "odd_one_out" on a member-facing surface.
  { key: "instruction_follow", label: "Instruction Following", category: "focus", scored: true },
  { key: "odd_one_out", label: "Odd One Out", category: "logic", scored: true },
];

/**
 * Touch (screen) activities served by the engine. Categories agreed 6 Dec 2026.
 * Breath Garden is participation-only. Keep in step with bc_activities.category (migration 0128).
 */
export const TOUCH_ACTIVITIES: readonly VoiceActivityDef[] = [
  { key: "face_name_match", label: "Face-Name Match", category: "memory", scored: true },
  { key: "remember_later", label: "Remember Later", category: "memory", scored: true },
  { key: "listen_closely", label: "Listen Closely", category: "focus", scored: true },
  { key: "number_trails", label: "Number Trails", category: "focus", scored: true },
  { key: "dual_task_walk", label: "Dual Task Walk", category: "focus", scored: true },
  { key: "category_sort", label: "Category Sort", category: "logic", scored: true },
  { key: "breath_garden", label: "Breath Garden", category: "growth", scored: false },
];
/** Every engine activity, either mode. Category lookups and labels read this. */
export const ALL_ACTIVITIES: readonly VoiceActivityDef[] = [...VOICE_ACTIVITIES, ...TOUCH_ACTIVITIES];

/**
 * Member-facing names. Karim's final mapping, 7 Dec 2026.
 *
 * The keys are internal and deliberately unchanged — `logic` and `growth` are
 * what `bc_activities.category` stores and what the dashboard filters pass
 * around. Only what a member reads changes: "Thinking" rather than "Logic",
 * and "Curiosity & Wellbeing" rather than "Growth".
 *
 * Display only. Nothing routes on these — `area` does that (see CLAUDE.md).
 */
export const CATEGORY_LABEL: Record<VoiceCategory, string> = {
  memory: "Memory", focus: "Focus", logic: "Thinking", growth: "Curiosity & Wellbeing",
};

const BY_KEY = new Map(ALL_ACTIVITIES.map((a) => [a.key, a]));
export const activityDef = (key: string | null | undefined) => (key ? BY_KEY.get(key) ?? null : null);
export const activityLabel = (key: string) => BY_KEY.get(key)?.label ?? key;
export const categoryOf = (key: string): VoiceCategory | null => BY_KEY.get(key)?.category ?? null;

// ───────────────────────────── tunable rules ───────────────────────────────

/** A session with no engine evidence for this long is stale: never shown as live. */
export const STALE_AFTER_MS = 15 * 60_000;
/** Beyond this a never-closed session is history ("unfinished"), not a technical issue. */
export const LIVE_HORIZON_MS = 4 * 3_600_000;
/** Groups smaller than this are suppressed in shared snapshots. */
export const MIN_GROUP_SIZE = 5;
/** Eligible independent first attempts needed before a member trend is shown. */
export const BASELINE_MIN_ATTEMPTS = 4;
export const POLL_INTERVAL_MS = 10_000;

// ───────────────────────────── fact shapes ─────────────────────────────────

export type DetailStatus = "participated" | "confirmed" | "pending_review" | "skipped" | "technical_failure";
export type AttemptKind = "independent_first" | "repeat" | "assisted";

export interface DetailFact {
  detailId: string;
  stepId: string;
  sessionId: string;
  activityKey: string;
  level: number;
  language: string;
  mode: "voice" | "screen";
  programKey: string | null;
  contentVersion: string | null;
  itemRef: string | null;
  deviceType: string | null;
  status: DetailStatus;
  points: number;
  maxPoints: number;
  hintUsed: boolean;
  attemptKind: AttemptKind;
  at: Date;
  synthetic: boolean;
  profileKey?: string; // server-only grouping key, never serialised
}

export interface SessionFact {
  id: string;
  startedAt: Date;
  completedAt: Date | null;
  abandoned: boolean;
  lastEventAt: Date | null;
  mode: "voice" | "screen";
  language: string;
  programKey: string | null;
  deviceType: string | null;
  synthetic: boolean;
  /** latest stage evidence, from events */
  events: EventFact[];
  /** first activity in session (for the Activity column) */
  currentActivityKey: string | null;
  currentLevel: number | null;
  currentStepIndex: number | null;
  stepsPlanned: number | null;
}

export type EventType =
  | "session_started" | "step_presented" | "listening" | "answering" | "awaiting_review"
  | "step_scored" | "review_resolved" | "transcription_failed" | "disconnected" | "reconnected"
  | "session_completed" | "session_abandoned";

export interface EventFact {
  seq: number;
  eventType: EventType;
  occurredAt: Date;
  stepIndex: number | null;
  activityKey: string | null;
  level: number | null;
}

// ─────────────────────────── scoring semantics ─────────────────────────────

export interface ScoreSummary {
  confirmedPoints: number;
  confirmedMax: number;     // accuracy denominator: confirmed details only
  pendingCount: number;
  skippedCount: number;
  technicalCount: number;
  totalMax: number;         // every detail's max, for "x of y points" wording
  totalDetails: number;
}

export function summariseScore(details: readonly Pick<DetailFact, "status" | "points" | "maxPoints">[]): ScoreSummary {
  const s: ScoreSummary = {
    confirmedPoints: 0, confirmedMax: 0, pendingCount: 0, skippedCount: 0, technicalCount: 0,
    totalMax: 0, totalDetails: details.length,
  };
  for (const d of details) {
    s.totalMax += d.maxPoints;
    if (d.status === "confirmed") { s.confirmedPoints += d.points; s.confirmedMax += d.maxPoints; }
    else if (d.status === "pending_review") s.pendingCount += 1;
    else if (d.status === "skipped") s.skippedCount += 1;
    else if (d.status === "technical_failure") s.technicalCount += 1;
  }
  return s;
}

const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/**
 * "1 of 2 points confirmed · 1 awaiting review". Unresolved or failed details
 * are named, never folded into an error count.
 */
export function describeScore(details: readonly Pick<DetailFact, "status" | "points" | "maxPoints">[]): string {
  if (details.length && details.every(row => row.status === "participated")) return "Participation only";
  const s = summariseScore(details);
  const parts = [`${num(s.confirmedPoints)} of ${num(s.totalMax)} points confirmed`];
  if (s.pendingCount) parts.push(`${s.pendingCount} awaiting review`);
  if (s.skippedCount) parts.push(`${s.skippedCount} skipped`);
  if (s.technicalCount) parts.push(`${s.technicalCount} technical ${s.technicalCount === 1 ? "failure" : "failures"}`);
  return parts.join(" · ");
}

/** Share of confirmed points; null when nothing is confirmed (not 0%). */
export function accuracy(s: Pick<ScoreSummary, "confirmedPoints" | "confirmedMax">): number | null {
  return s.confirmedMax > 0 ? s.confirmedPoints / s.confirmedMax : null;
}

// ───────────────────────── live session state ──────────────────────────────

export type LiveState =
  | "in_progress" | "listening" | "answering" | "awaiting_review" | "disconnected" | "technical_issue"
  | "completed" | "abandoned" | "stale";

export interface LiveRow {
  id: string;
  label: string;
  state: LiveState;
  stateEvidence: string;
  activityKey: string | null;
  level: number | null;
  stage: string;
  startedAt: string;
  lastUpdateAt: string;
  elapsedSeconds: number;
  needsReview: number;
  technical: boolean;
  synthetic: boolean;
}

/**
 * Order events deterministically so out-of-order delivery and repeats cannot
 * change the answer: by occurredAt, then seq. Duplicate seqs collapse.
 */
export function orderEvents(events: readonly EventFact[]): EventFact[] {
  const seen = new Set<number>();
  return [...events]
    .filter((e) => (seen.has(e.seq) ? false : (seen.add(e.seq), true)))
    .sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime() || a.seq - b.seq);
}

const STAGE_TEXT: Partial<Record<EventType, string>> = {
  session_started: "Started", step_presented: "Activity presented", listening: "Listening",
  answering: "Member answering", awaiting_review: "Awaiting review", step_scored: "Response saved",
  review_resolved: "Review resolved", transcription_failed: "Transcription failed",
  disconnected: "Disconnected", reconnected: "Reconnected", session_completed: "Completed",
  session_abandoned: "Ended early",
};

/**
 * Derive what we can PROVE. "Listening"/"answering" appear only when the voice
 * client reported that stage; a presented step alone is just "in progress".
 */
export function deriveLiveRow(
  session: SessionFact, pendingDetails: number, label: string, now: Date,
): LiveRow {
  const events = orderEvents(session.events);
  const last = events[events.length - 1];
  const lastAt = last?.occurredAt ?? session.lastEventAt ?? session.startedAt;
  const age = now.getTime() - lastAt.getTime();
  const elapsed = Math.max(0, Math.round(((session.completedAt ?? now).getTime() - session.startedAt.getTime()) / 1000));

  let state: LiveState = "in_progress";
  let evidence = "Session open; no stage reported yet";
  if (session.completedAt) { state = "completed"; evidence = "Engine recorded completion"; }
  else if (session.abandoned) { state = "abandoned"; evidence = "Engine recorded the session as ended early"; }
  else if (age > STALE_AFTER_MS) {
    state = "stale";
    evidence = `No activity for ${Math.round(age / 60_000)} minutes — treated as unfinished, not live`;
  } else if (last) {
    switch (last.eventType) {
      case "listening": state = "listening"; evidence = "Voice client reported listening"; break;
      case "answering": state = "answering"; evidence = "Voice client reported the member is answering"; break;
      case "disconnected": state = "disconnected"; evidence = "Connection dropped; no reconnect seen"; break;
      case "transcription_failed": state = "technical_issue"; evidence = "Transcription failed on the latest response"; break;
      default: evidence = `Latest evidence: ${STAGE_TEXT[last.eventType] ?? last.eventType}`;
    }
  }
  if (state !== "stale" && state !== "completed" && state !== "abandoned" && state !== "disconnected" &&
      state !== "technical_issue" && pendingDetails > 0) {
    state = "awaiting_review"; evidence = `${pendingDetails} response${pendingDetails === 1 ? "" : "s"} waiting for review`;
  }
  const stepEvent = [...events].reverse().find((e) => e.activityKey);
  return {
    id: session.id, label, state, stateEvidence: evidence,
    activityKey: stepEvent?.activityKey ?? session.currentActivityKey,
    level: stepEvent?.level ?? session.currentLevel,
    stage: last ? STAGE_TEXT[last.eventType] ?? last.eventType : "Started",
    startedAt: session.startedAt.toISOString(), lastUpdateAt: lastAt.toISOString(),
    elapsedSeconds: elapsed, needsReview: pendingDetails,
    technical: state === "technical_issue" || state === "disconnected", synthetic: session.synthetic,
  };
}

export const isLiveState = (s: LiveState) =>
  s === "in_progress" || s === "listening" || s === "answering" || s === "awaiting_review";

// ───────────────────────────── periods ─────────────────────────────────────

export interface Period { from: Date; to: Date } // [from, to)

export function previousPeriod(p: Period): Period {
  const len = p.to.getTime() - p.from.getTime();
  return { from: new Date(p.from.getTime() - len), to: new Date(p.from.getTime()) };
}
export const inPeriod = (d: Date, p: Period) => d >= p.from && d < p.to;

// ───────────────────────────── headline metrics ────────────────────────────

export interface Ratio { n: number; d: number; pct: number | null }
const ratio = (n: number, d: number): Ratio => ({ n, d, pct: d > 0 ? n / d : null });

export interface Headline {
  completedSessions: Ratio;      // completed / started in period
  independentCorrect: Ratio;     // fully-correct / confirmed independent first-attempt details
  independentPoints: Ratio;      // partial credit preserved: points / max over the same details
  hintUse: Ratio;                // details with a hint / all details with a response
  unresolved: Ratio;             // pending review / all details
  skipped: number;
  technicalFailures: number;
  confirmedPoints: number;
  pendingReview: number;
}

export function headline(details: readonly DetailFact[], sessions: readonly SessionFact[], p: Period): Headline {
  const ds = details.filter((d) => inPeriod(d.at, p) && activityDef(d.activityKey)?.scored !== false);
  const started = sessions.filter((s) => inPeriod(s.startedAt, p));
  const completed = started.filter((s) => s.completedAt);
  const indep = ds.filter((d) => d.status === "confirmed" && d.attemptKind === "independent_first" && !d.hintUsed);
  const responded = ds.filter((d) => d.status === "confirmed" || d.status === "pending_review");
  return {
    completedSessions: ratio(completed.length, started.length),
    independentCorrect: ratio(indep.filter((d) => d.points >= d.maxPoints).length, indep.length),
    independentPoints: ratio(
      indep.reduce((a, d) => a + d.points, 0), indep.reduce((a, d) => a + d.maxPoints, 0)),
    hintUse: ratio(responded.filter((d) => d.hintUsed).length, responded.length),
    unresolved: ratio(ds.filter((d) => d.status === "pending_review").length, ds.length),
    skipped: ds.filter((d) => d.status === "skipped").length,
    technicalFailures: ds.filter((d) => d.status === "technical_failure").length,
    confirmedPoints: ds.filter((d) => d.status === "confirmed").reduce((a, d) => a + d.points, 0),
    pendingReview: ds.filter((d) => d.status === "pending_review").length,
  };
}

export interface CategoryParticipation {
  category: VoiceCategory; label: string;
  sessions: number;       // sessions with ≥1 response in the category
  sessionsOfStarted: Ratio;
  responses: number;
}

export function participation(details: readonly DetailFact[], sessions: readonly SessionFact[], p: Period): CategoryParticipation[] {
  const started = sessions.filter((s) => inPeriod(s.startedAt, p)).length;
  return VOICE_CATEGORIES.map((category) => {
    const ds = details.filter((d) => inPeriod(d.at, p) && categoryOf(d.activityKey) === category);
    const sess = new Set(ds.map((d) => d.sessionId)).size;
    return { category, label: CATEGORY_LABEL[category], sessions: sess, sessionsOfStarted: ratio(sess, started), responses: ds.length };
  });
}

/** What moved: per activity × level contribution to a metric's change. */
export interface Contribution {
  activityKey: string; activityLabel: string; level: number;
  current: Ratio; previous: Ratio; deltaPoints: number | null;
}

export type ChangeMetric = "independentCorrect" | "hintUse" | "unresolved";

export function contributions(
  details: readonly DetailFact[], cur: Period, metric: ChangeMetric,
): Contribution[] {
  const prev = previousPeriod(cur);
  const pick = (ds: DetailFact[]): [number, number] => {
    if (metric === "independentCorrect") {
      const e = ds.filter((d) => d.status === "confirmed" && d.attemptKind === "independent_first" && !d.hintUsed);
      return [e.filter((d) => d.points >= d.maxPoints).length, e.length];
    }
    if (metric === "hintUse") {
      const r = ds.filter((d) => d.status === "confirmed" || d.status === "pending_review");
      return [r.filter((d) => d.hintUsed).length, r.length];
    }
    return [ds.filter((d) => d.status === "pending_review").length, ds.length];
  };
  const keys = new Set<string>();
  for (const d of details) if (inPeriod(d.at, cur) || inPeriod(d.at, prev)) keys.add(`${d.activityKey}|${d.level}`);
  const rows: Contribution[] = [];
  for (const k of keys) {
    const [a, l] = k.split("|"); const level = Number(l);
    const sel = (pp: Period) => details.filter((d) => d.activityKey === a && d.level === level && inPeriod(d.at, pp));
    const [cn, cd] = pick(sel(cur)); const [pn, pd] = pick(sel(prev));
    const c = ratio(cn, cd), pr = ratio(pn, pd);
    rows.push({ activityKey: a!, activityLabel: activityLabel(a!), level, current: c, previous: pr,
      deltaPoints: c.pct != null && pr.pct != null ? (c.pct - pr.pct) * 100 : null });
  }
  return rows.sort((x, y) => Math.abs(y.deltaPoints ?? 0) - Math.abs(x.deltaPoints ?? 0) || y.current.d - x.current.d);
}

// ───────────────────────── member trend (comparable only) ──────────────────

export interface TrendPoint { at: string; pct: number }
export interface MemberTrend {
  comparableKey: string; eligibleAttempts: number; status: "building_baseline" | "ready";
  points: TrendPoint[]; note: string;
}

/**
 * Same activity, level, language and response mode only; independent first
 * attempts only (no repeats, no hint-assisted, nothing awaiting review).
 */
export function memberTrend(details: readonly DetailFact[], like: Pick<DetailFact, "activityKey" | "level" | "language" | "mode">): MemberTrend {
  const comparableKey = `${like.activityKey}|L${like.level}|${like.language}|${like.mode}`;
  const eligible = details
    .filter((d) => d.activityKey === like.activityKey && d.level === like.level && d.language === like.language &&
      d.mode === like.mode && d.status === "confirmed" && d.attemptKind === "independent_first" && !d.hintUsed)
    .sort((a, b) => a.at.getTime() - b.at.getTime());
  const bySession = new Map<string, DetailFact[]>();
  for (const d of eligible) bySession.set(d.sessionId, [...(bySession.get(d.sessionId) ?? []), d]);
  const points: TrendPoint[] = [...bySession.values()].map((g) => ({
    at: g[0]!.at.toISOString(), pct: g.reduce((a, d) => a + d.points, 0) / g.reduce((a, d) => a + d.maxPoints, 0),
  }));
  const ready = bySession.size >= BASELINE_MIN_ATTEMPTS;
  return {
    comparableKey, eligibleAttempts: bySession.size, status: ready ? "ready" : "building_baseline",
    points: ready ? points : [],
    note: ready
      ? "Comparable independent first attempts only. Not a diagnosis."
      : `Building baseline: ${bySession.size} of ${BASELINE_MIN_ATTEMPTS} comparable independent sessions so far.`,
  };
}

// ───────────────────────────── small-group suppression ─────────────────────

export const SUPPRESSED = "fewer than 5" as const;
export function suppressCount(n: number, k = MIN_GROUP_SIZE): number | typeof SUPPRESSED {
  return n > 0 && n < k ? SUPPRESSED : n;
}

// ───────────────────────────── attention worklist ──────────────────────────

export type FindingKind = "content" | "interaction" | "member";
export interface Finding {
  id: string; kind: FindingKind; severity: 1 | 2 | 3;
  title: string; reason: string; nextAction: string;
  window: { from: string; to: string }; sample: { n: number; d: number; unit: string };
  evidence: { label: string; value: string }[];
  /** sessions that support the finding, as pseudonymous labels */
  sessionLabels: string[];
  filter?: { activity?: string; level?: number; device?: string };
}

export const FINDING_RULES = {
  itemMinAttempts: 4, itemAmbiguousShare: 0.5, itemMinAmbiguous: 2,
  deviceMinResponses: 8, deviceFailureShare: 0.2,
  reconnectMinDisconnected: 3, reconnectUnfinishedShare: 0.5,
  dropoffMinSessions: 5, dropoffShare: 0.4,
} as const;

/** Small deterministic id hash (FNV-1a); ids are stable, not secret. */
const hash = (s: string) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
};

export function findings(
  details: readonly DetailFact[], sessions: readonly SessionFact[], p: Period,
  labelOf: (sessionId: string) => string,
): Finding[] {
  const out: Finding[] = [];
  const win = { from: p.from.toISOString(), to: p.to.toISOString() };
  const ds = details.filter((d) => inPeriod(d.at, p));
  const R = FINDING_RULES;

  // content — one item repeatedly produces ambiguous (pending) answers
  const byItem = new Map<string, DetailFact[]>();
  for (const d of ds) if (d.itemRef) byItem.set(d.itemRef, [...(byItem.get(d.itemRef) ?? []), d]);
  for (const [ref, g] of byItem) {
    const amb = g.filter((d) => d.status === "pending_review");
    if (g.length >= R.itemMinAttempts && amb.length >= R.itemMinAmbiguous && amb.length / g.length >= R.itemAmbiguousShare) {
      const d0 = g[0]!;
      out.push({
        id: `content-${hash(ref)}`, kind: "content", severity: 2,
        title: `${activityLabel(d0.activityKey)} item keeps producing unclear answers`,
        reason: `${amb.length} of ${g.length} responses to the same item could not be confirmed automatically.`,
        nextAction: "Review the item wording and its accepted answers, then resolve the waiting responses.",
        window: win, sample: { n: amb.length, d: g.length, unit: "responses to this item" },
        evidence: [{ label: "Item reference", value: ref.slice(0, 8) }, { label: "Content version", value: d0.contentVersion ?? "unknown" }],
        sessionLabels: [...new Set(amb.map((d) => labelOf(d.sessionId)))].slice(0, 8),
        filter: { activity: d0.activityKey, level: d0.level },
      });
    }
  }

  // interaction quality — transcription failures concentrated on one device type
  const byDevice = new Map<string, DetailFact[]>();
  for (const d of ds) if (d.mode === "voice" && d.deviceType) byDevice.set(d.deviceType, [...(byDevice.get(d.deviceType) ?? []), d]);
  for (const [dev, g] of byDevice) {
    const fails = g.filter((d) => d.status === "technical_failure");
    if (g.length >= R.deviceMinResponses && fails.length / g.length >= R.deviceFailureShare) {
      out.push({
        id: `device-${hash(dev)}`, kind: "interaction", severity: 1,
        title: `Transcription failures on ${dev} devices`,
        reason: `${fails.length} of ${g.length} voice responses on ${dev} could not be transcribed reliably.`,
        nextAction: "Check microphone permissions and the speech-to-text path for this device type.",
        window: win, sample: { n: fails.length, d: g.length, unit: "voice responses" },
        evidence: [{ label: "Device type", value: dev }],
        sessionLabels: [...new Set(fails.map((d) => labelOf(d.sessionId)))].slice(0, 8),
        filter: { device: dev },
      });
    }
  }

  // interaction quality — reconnect problems that leave sessions unfinished
  const inWin = sessions.filter((s) => inPeriod(s.startedAt, p));
  const dropped = inWin.filter((s) => s.events.some((e) => e.eventType === "disconnected"));
  const unfinished = dropped.filter((s) => !s.completedAt);
  if (dropped.length >= R.reconnectMinDisconnected && unfinished.length / dropped.length >= R.reconnectUnfinishedShare) {
    out.push({
      id: "reconnect-unfinished", kind: "interaction", severity: 1,
      title: "Reconnects are leaving sessions unfinished",
      reason: `${unfinished.length} of ${dropped.length} sessions that lost connection never finished.`,
      nextAction: "Test resuming a dropped voice session and check the reconnect timeout.",
      window: win, sample: { n: unfinished.length, d: dropped.length, unit: "sessions that disconnected" },
      evidence: [], sessionLabels: unfinished.slice(0, 8).map((s) => labelOf(s.id)),
    });
  }

  // member — sessions stopping part-way at one activity/level (attendance, not ability)
  const stopped = new Map<string, { n: number; d: number; ids: string[] }>();
  for (const s of inWin) {
    if (!s.currentActivityKey || s.currentLevel == null) continue;
    const k = `${s.currentActivityKey}|${s.currentLevel}`;
    const rec = stopped.get(k) ?? { n: 0, d: 0, ids: [] };
    rec.d += 1;
    if (!s.completedAt) { rec.n += 1; rec.ids.push(s.id); }
    stopped.set(k, rec);
  }
  for (const [k, v] of stopped) {
    if (v.d >= R.dropoffMinSessions && v.n / v.d >= R.dropoffShare) {
      const [a, l] = k.split("|");
      out.push({
        id: `dropoff-${hash(k)}`, kind: "member", severity: 3,
        title: `${activityLabel(a!)} level ${l}: many sessions are not finished`,
        reason: `${v.n} of ${v.d} sessions reaching this point ended without completing. This is about finishing sessions, not ability.`,
        nextAction: "Look at the activity length and prompt clarity; consider a gentler intro.",
        window: win, sample: { n: v.n, d: v.d, unit: "sessions" }, evidence: [],
        sessionLabels: v.ids.slice(0, 8).map(labelOf), filter: { activity: a!, level: Number(l) },
      });
    }
  }
  return out.sort((a, b) => a.severity - b.severity || b.sample.n - a.sample.n);
}

// ───────────────────────────── filters ─────────────────────────────────────

export interface DashboardFilters {
  from: string; to: string; compare: boolean;
  category?: VoiceCategory; activity?: string; level?: number; lang?: string;
  mode?: "voice" | "screen"; program?: string; version?: string;
  data: "real" | "synthetic" | "all"; device?: string;
}
export const FILTER_KEYS = ["from", "to", "compare", "category", "activity", "level", "lang", "mode", "program", "version", "data", "device"] as const;
