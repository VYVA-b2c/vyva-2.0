import { noPerformance } from "../../../../shared/brain-reporting.mjs";
import { createHash } from "node:crypto";
import type { Pool, QueryResultRow } from "pg";
import {
  VOICE_ACTIVITIES, ALL_ACTIVITIES, accuracy, activityLabel, categoryOf, contributions, deriveLiveRow, describeScore, findings, headline,
  isLiveState, MIN_GROUP_SIZE, memberTrend, participation, previousPeriod, summariseScore, SUPPRESSED,
  type ChangeMetric, type DashboardFilters, type DetailFact, type Finding, type Headline, type LiveRow, type Ratio,
} from "../../../../shared/brainCoachDashboard.js";
import { periodOf } from "./filters.js";
import { loadDetails, loadLiveCandidates, loadSessions, maxEventSeq, type Scope } from "./repository.js";

const LABEL_SECRET = process.env.BRAIN_COACH_LABEL_SECRET || process.env.JWT_SECRET || "development-only-label-secret";

/** Stable, non-reversible per-deployment label such as "S-7K2F". */
export function sessionLabel(sessionId: string): string {
  const h = createHash("sha256").update(`${LABEL_SECRET}:${sessionId}`).digest("hex");
  return `S-${parseInt(h.slice(0, 8), 16).toString(36).toUpperCase().padStart(4, "0").slice(-4)}`;
}

// ───────────────────────────── overview ────────────────────────────────────

export interface Overview {
  generatedAt: string;
  filters: DashboardFilters;
  period: { from: string; to: string };
  previousPeriod: { from: string; to: string } | null;
  includesSynthetic: boolean;
  headline: Headline;
  previous: Headline | null;
  participation: ReturnType<typeof participation>;
  previousParticipation: ReturnType<typeof participation> | null;
  contributions: Record<ChangeMetric, ReturnType<typeof contributions>>;
  findings: Finding[];
  scoreByActivity: { activityKey: string; label: string; category: string; confirmedPoints: number; confirmedMax: number; pending: number; skipped: number; technical: number; scored: boolean }[];
  dailySeries: { day: string; completed: number; started: number }[];
  /** Sessions in the last 90 days by data source, ignoring other filters, so an empty view can be explained truthfully. */
  availability: { real: number; synthetic: number };
}

export async function buildOverview(pool: Pool, f: DashboardFilters, scope: Scope, now = new Date()): Promise<Overview> {
  const cur = periodOf(f);
  const prev = previousPeriod(cur);
  const [details, sessions] = await Promise.all([
    loadDetails(pool, f, scope),
    loadSessions(pool, f, scope, f.compare ? prev.from : cur.from, cur.to),
  ]);
  const h = headline(details, sessions, cur);
  const ph = f.compare ? headline(details, sessions, prev) : null;
  const metrics: ChangeMetric[] = ["independentCorrect", "hintUse", "unresolved"];
  const scoreByActivity = ALL_ACTIVITIES.map((a) => {
    const ds = details.filter((d) => d.activityKey === a.key && d.at >= cur.from && d.at < cur.to);
    const s = summariseScore(ds);
    return { activityKey: a.key, label: a.label, category: a.category, confirmedPoints: s.confirmedPoints,
      confirmedMax: s.confirmedMax, pending: s.pendingCount, skipped: s.skippedCount, technical: s.technicalCount, scored: a.scored };
  }).filter((r) => r.pending + r.skipped + r.technical + r.confirmedMax > 0 || !f.activity);
  const days: Record<string, { started: number; completed: number }> = {};
  for (let t = cur.from.getTime(); t < cur.to.getTime(); t += 86_400_000) days[new Date(t).toISOString().slice(0, 10)] = { started: 0, completed: 0 };
  for (const s of sessions) {
    if (s.startedAt >= cur.from && s.startedAt < cur.to) {
      const k = s.startedAt.toISOString().slice(0, 10); if (days[k]) { days[k]!.started++; if (s.completedAt) days[k]!.completed++; }
    }
  }
  const av = await pool.query(`select count(*) filter (where not is_synthetic)::int as real, count(*) filter (where is_synthetic)::int as synthetic from public.bc_sessions where started_at >= $1`, [new Date(now.getTime() - 90 * 86_400_000)]);
  return {
    generatedAt: now.toISOString(), filters: f,
    availability: { real: av.rows[0].real, synthetic: av.rows[0].synthetic },
    period: { from: cur.from.toISOString(), to: cur.to.toISOString() },
    previousPeriod: f.compare ? { from: prev.from.toISOString(), to: prev.to.toISOString() } : null,
    includesSynthetic: f.data !== "real",
    headline: h, previous: ph,
    participation: participation(details, sessions, cur),
    previousParticipation: f.compare ? participation(details, sessions, prev) : null,
    contributions: Object.fromEntries(metrics.map((m) => [m, contributions(details, cur, m).slice(0, 8)])) as Overview["contributions"],
    findings: findings(details, sessions, cur, sessionLabel),
    scoreByActivity,
    dailySeries: Object.entries(days).map(([day, v]) => ({ day, ...v })),
  };
}

// ───────────────────────────── live ────────────────────────────────────────

export interface LiveSnapshot {
  generatedAt: string;
  cursor: number;
  rows: LiveRow[];
  counts: { live: number; needsReview: number; technical: number; waitingForOutcome: number };
}

export async function buildLive(pool: Pool, f: DashboardFilters, scope: Scope, now = new Date()): Promise<LiveSnapshot> {
  const [{ sessions, pending }, cursor] = await Promise.all([loadLiveCandidates(pool, f, scope, now), maxEventSeq(pool)]);
  const rows = sessions
    .map((s) => deriveLiveRow(s, pending.get(s.id) ?? 0, sessionLabel(s.id), now))
    // Show: genuinely live, or something a person still has to act on. Stale/closed with nothing pending is history.
    .filter((r) => isLiveState(r.state) || r.technical || r.needsReview > 0)
    .filter((r) => !(r.state === "stale" && r.needsReview === 0))
    .sort((a, b) => Date.parse(b.lastUpdateAt) - Date.parse(a.lastUpdateAt));
  return {
    generatedAt: now.toISOString(), cursor, rows,
    counts: {
      live: rows.filter((r) => isLiveState(r.state)).length,
      needsReview: rows.reduce((a, r) => a + r.needsReview, 0),
      technical: rows.filter((r) => r.technical).length,
      waitingForOutcome: rows.filter((r) => r.needsReview > 0).length,
    },
  };
}

// ───────────────────────────── session detail ──────────────────────────────

export async function buildSessionDetail(pool: Pool, sessionId: string, scope: Scope, now = new Date()) {
  const scopeSql = scope.workspaceIds
    ? ` and exists (select 1 from public.bc_member_state ms where ms.profile_id = s.profile_id and ms.workspace_id = any($2::text[]))` : "";
  const sv: unknown[] = [sessionId]; if (scope.workspaceIds) sv.push(scope.workspaceIds);
  const sr = await pool.query(
    `select s.id, s.profile_id, s.started_at, s.completed_at, s.abandoned, s.last_event_at, s.mode, s.language, s.device_type, s.is_synthetic,
            s.metadata->>'program_key' as program_key
       from public.bc_sessions s where s.id = $1${scopeSql}`, sv);
  const s = sr.rows[0];
  if (!s) return null;
  const [steps, ev, ds] = await Promise.all([
    pool.query(`select id, step_index, activity_key, level, content_version, score::float8 score, accuracy_pct::float8 accuracy_pct, completed
                  from public.bc_session_steps where session_id = $1 order by step_index`, [sessionId]),
    pool.query(`select seq, event_type, occurred_at, step_index, activity_key from public.bc_session_events where session_id = $1 order by occurred_at, seq`, [sessionId]),
    pool.query(`select d.id, d.step_id, d.detail_key, d.status, d.points::float8 points, d.max_points::float8 max_points, d.hint_used, d.attempt_kind, d.version, d.resolved_at
                  from public.bc_step_details d where d.session_id = $1 order by d.created_at`, [sessionId]),
  ]);
  const unscored = new Set(steps.rows.filter(st => noPerformance(st.activity_key)).map(st => st.id));
  const byStep = new Map<string, QueryResultRow[]>();
  for (const d of ds.rows) if (!unscored.has(d.step_id)) byStep.set(d.step_id, [...(byStep.get(d.step_id) ?? []), d]);
  const asFacts = (rows: QueryResultRow[]) => rows.map((d) => ({ status: d.status, points: d.points, maxPoints: d.max_points }));

  // Comparable history for the same member only; returned without identity.
  const history = await pool.query(
    `select d.id as detail_id, d.step_id, d.session_id, st.activity_key, st.level, s2.language, coalesce(d.response_mode, s2.mode) mode,
            d.status, d.points::float8 points, d.max_points::float8 max_points, d.hint_used, d.attempt_kind, st.created_at at, s2.is_synthetic
       from public.bc_step_details d join public.bc_session_steps st on st.id = d.step_id join public.bc_sessions s2 on s2.id = d.session_id
      where s2.profile_id = $1 and s2.is_synthetic = $2`, [s.profile_id, s.is_synthetic]);
  const histFacts: DetailFact[] = history.rows.filter(r => !noPerformance(r.activity_key)).map((r) => ({
    detailId: r.detail_id, stepId: r.step_id, sessionId: r.session_id, activityKey: r.activity_key, level: r.level, language: r.language,
    mode: r.mode, programKey: null, contentVersion: null, itemRef: null, deviceType: null, status: r.status, points: r.points,
    maxPoints: r.max_points, hintUsed: r.hint_used, attemptKind: r.attempt_kind, at: new Date(r.at), synthetic: r.is_synthetic,
  }));

  const stepRows = steps.rows.map((st) => {
    const sd = byStep.get(st.id) ?? [];
    const like = { activityKey: st.activity_key, level: st.level, language: s.language, mode: s.mode };
    return {
      stepIndex: st.step_index, activityKey: st.activity_key, activity: activityLabel(st.activity_key),
      category: categoryOf(st.activity_key), level: st.level, contentVersion: st.content_version,
      scoreText: unscored.has(st.id) ? "Participation only" : describeScore(asFacts(sd)), accuracy: accuracy(summariseScore(asFacts(sd))),
      details: sd.map((d) => ({ id: d.id, key: d.detail_key, status: d.status, points: d.points, maxPoints: d.max_points,
        hintUsed: d.hint_used, attemptKind: d.attempt_kind, version: d.version, resolvedAt: d.resolved_at })),
      trend: memberTrend(histFacts, like),
    };
  });
  const all = ds.rows.filter(d => !unscored.has(d.step_id));
  return {
    id: s.id, label: sessionLabel(s.id), synthetic: s.is_synthetic, mode: s.mode, language: s.language,
    programKey: s.program_key, deviceType: s.device_type,
    startedAt: new Date(s.started_at).toISOString(), completedAt: s.completed_at ? new Date(s.completed_at).toISOString() : null,
    abandoned: s.abandoned, generatedAt: now.toISOString(),
    scoreText: !all.length && unscored.size === steps.rows.length && unscored.size > 0 ? "Participation only" : describeScore(asFacts(all)), steps: stepRows,
    events: ev.rows.map((e) => ({ seq: Number(e.seq), type: e.event_type, at: new Date(e.occurred_at).toISOString(), stepIndex: e.step_index })),
  };
}

// ───────────────────────────── content inventory ───────────────────────────

export interface InventoryRow {
  activityKey: string; label: string; category: string;
  stored: number;                // items staged for the latest version per locale
  locales: { locale: string; version: string; items: number; reviewStatus: string }[];
  distinctServed: number;        // distinct items actually served in the period (usage, not inventory)
  note: string | null;
}

export async function buildInventory(pool: Pool, f: DashboardFilters, scope: Scope): Promise<{ rows: InventoryRow[]; available: boolean }> {
  const reg = await pool.query(`select to_regclass('bc_editorial.voice_practice_items') as t`);
  if (!reg.rows[0].t) return { rows: [], available: false };
  const inv = await pool.query(
    `select activity_key, locale, version, review_status, count(*)::int items
       from bc_editorial.voice_practice_items group by 1,2,3,4`);
  const riddles = await pool.query(`select locale, version, count(*)::int items from bc_editorial.riddle_bank_items group by 1,2`);
  const curious = await pool.query(`select locale, version, count(*)::int items from bc_editorial.curious_minds_items group by 1,2`);
  const cur = periodOf(f);
  const served = await pool.query(
    `select st.activity_key, count(distinct coalesce(st.raw_response->>'editorial_item_id', st.content_item_id::text))::int n
       from public.bc_session_steps st join public.bc_sessions s on s.id = st.session_id
      where st.created_at >= $1 and st.created_at < $2 and ${f.data === "real" ? "s.is_synthetic = false" : f.data === "synthetic" ? "s.is_synthetic = true" : "true"}
      group by 1`, [cur.from, cur.to]);
  const servedBy = new Map(served.rows.map((r) => [r.activity_key, r.n]));
  const latest = (rows: { locale: string; version: string; items: number; reviewStatus: string }[]) => {
    const best = new Map<string, { locale: string; version: string; items: number; reviewStatus: string }>();
    for (const r of rows) {
      const p = best.get(r.locale);
      if (!p || r.version > p.version) best.set(r.locale, r);
    }
    return [...best.values()].sort((a, b) => a.locale.localeCompare(b.locale));
  };
  const rows: InventoryRow[] = VOICE_ACTIVITIES.map((a) => {
    let locales: InventoryRow["locales"] = [];
    let note: string | null = null;
    const practice = inv.rows.filter((r) => r.activity_key === a.key).map((r) => ({ locale: r.locale, version: r.version, items: r.items, reviewStatus: r.review_status }));
    if (practice.length) locales = latest(practice);
    else if (a.key === "spoken_riddles") locales = latest(riddles.rows.map((r) => ({ locale: r.locale, version: r.version, items: r.items, reviewStatus: "source bank — not yet staged for practice" })));
    else if (a.key === "curious_minds") locales = latest(curious.rows.map((r) => ({ locale: r.locale, version: r.version, items: r.items, reviewStatus: "editions staged" })));
    if (!locales.length) note = "No practice items staged in Development yet.";
    else if (a.key === "spoken_riddles" || a.key === "curious_minds") note = "Source content is stored; the voice runner does not serve it yet.";
    return { activityKey: a.key, label: a.label, category: a.category, stored: locales.reduce((x, l) => x + l.items, 0), locales,
      distinctServed: servedBy.get(a.key) ?? 0, note };
  });
  return { rows, available: true };
}

// ───────────────────────────── snapshots ───────────────────────────────────

const sRatio = (r: Ratio): Ratio | { n: typeof SUPPRESSED; d: typeof SUPPRESSED; pct: null } => {
  const small = (x: number) => x > 0 && x < MIN_GROUP_SIZE;
  return small(r.n) || small(r.d) ? { n: SUPPRESSED, d: SUPPRESSED, pct: null } : r;
};
const sCount = (n: number): number | typeof SUPPRESSED => (n > 0 && n < MIN_GROUP_SIZE ? SUPPRESSED : n);

/**
 * The aggregate-only payload frozen into a snapshot. No live rows, no session
 * labels, no per-session drill-through, no raw responses; small cells suppressed.
 */
export function snapshotPayload(o: Overview) {
  const h = (x: Headline) => ({
    completedSessions: sRatio(x.completedSessions), independentCorrect: sRatio(x.independentCorrect),
    independentPoints: sRatio(x.independentPoints), hintUse: sRatio(x.hintUse), unresolved: sRatio(x.unresolved),
    skipped: sCount(x.skipped), technicalFailures: sCount(x.technicalFailures),
  });
  return {
    kind: "brain_coach_voice_snapshot_v1",
    createdAt: o.generatedAt, period: o.period, previousPeriod: o.previousPeriod, filters: o.filters,
    includesSynthetic: o.includesSynthetic,
    minGroupSize: MIN_GROUP_SIZE,
    headline: h(o.headline), previous: o.previous ? h(o.previous) : null,
    participation: o.participation.map((p) => ({ category: p.category, label: p.label, sessions: sCount(p.sessions), sessionsOfStarted: sRatio(p.sessionsOfStarted) })),
    // Points are only shown when enough points were available to hide any one person's answers.
    scoreByActivity: o.scoreByActivity.map((a) => {
      const small = a.confirmedMax > 0 && a.confirmedMax < MIN_GROUP_SIZE;
      return { ...a, confirmedPoints: small ? SUPPRESSED : a.confirmedPoints, confirmedMax: small ? SUPPRESSED : a.confirmedMax,
        pending: sCount(a.pending), skipped: sCount(a.skipped), technical: sCount(a.technical) };
    }),
    contributions: Object.fromEntries(Object.entries(o.contributions).map(([k, rows]) => [k, rows.map((r) => ({
      activityKey: r.activityKey, activityLabel: r.activityLabel, level: r.level, current: sRatio(r.current), previous: sRatio(r.previous),
    }))])),
    findings: o.findings.map(({ sessionLabels: _l, evidence: _e, ...rest }) => ({ ...rest, sample: { ...rest.sample, n: sCount(rest.sample.n), d: sCount(rest.sample.d) } })),
    dailySeries: o.dailySeries.map((d) => ({ ...d, started: sCount(d.started), completed: sCount(d.completed) })),
  };
}

export type { Finding };
