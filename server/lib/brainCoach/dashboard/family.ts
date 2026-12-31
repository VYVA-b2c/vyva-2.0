import { noPerformance } from "../../../../shared/brain-reporting.mjs";
import type { Pool, QueryResultRow } from "pg";
import { activityLabel, categoryOf, CATEGORY_LABEL, VOICE_CATEGORIES, type VoiceCategory } from "../../../../shared/brainCoachDashboard.js";

/**
 * Family view of one person's voice practice. Aggregates only: no transcripts,
 * no answer content, no answer keys. Wording describes practice and tracking
 * signals, never ability. Trend labels are product-design rationale, not norms.
 */
export interface FSession { id: string; startedAt: Date; completedAt: Date | null; abandoned: boolean; mode: "voice" | "screen"; synthetic: boolean }
export interface FStep { sessionId: string; stepIndex: number; activityKey: string; level: number; seconds: number; completed: boolean; confirmedPts: number; confirmedMax: number; awaiting: number; language?: string; indPts?: number; indMax?: number }

export const TREND_MIN_SESSIONS = 3;
export const TREND_STEP = 0.1;
const DAY = 86_400_000;

export const dayKey = (d: Date, tz: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const hourIn = (d: Date, tz: string) => Number(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", hour12: false }).format(d)) % 24;
export const safeTz = (tz: unknown) => { try { if (typeof tz === "string") { new Intl.DateTimeFormat("en", { timeZone: tz }); return tz; } } catch { /* fall through */ } return "UTC"; };
const minutes = (s: number) => Math.round(s / 60);

export type TrendLabel = "building" | "similar" | "higher" | "lower";

export function buildFamilyOverview(sessions: FSession[], steps: FStep[], opts: { now: Date; days: number; tz: string }) {
  sessions = sessions.filter(s => !s.synthetic);
  const { now, days, tz } = opts;
  const from = now.getTime() - days * DAY;
  const inWin = sessions.filter((s) => s.startedAt.getTime() >= from && s.startedAt.getTime() <= now.getTime());
  const ids = new Set(inWin.map((s) => s.id));
  const st = steps.filter((s) => ids.has(s.sessionId));
  const secBySession = new Map<string, number>();
  for (const s of st) secBySession.set(s.sessionId, (secBySession.get(s.sessionId) ?? 0) + s.seconds);

  const dayMap = new Map<string, { sessions: number; seconds: number }>();
  for (const s of inWin) {
    const k = dayKey(s.startedAt, tz); const c = dayMap.get(k) ?? { sessions: 0, seconds: 0 };
    c.sessions += 1; c.seconds += secBySession.get(s.id) ?? 0; dayMap.set(k, c);
  }
  const calendar = Array.from({ length: days }, (_, i) => {
    const date = dayKey(new Date(now.getTime() - (days - 1 - i) * DAY), tz);
    const c = dayMap.get(date);
    return { date, sessions: c?.sessions ?? 0, minutes: c ? minutes(c.seconds) : 0 };
  });

  // streak: consecutive practised days ending today, or yesterday if today is still open
  let streak = 0; let i = calendar.length - 1;
  if (calendar[i]?.sessions === 0) i -= 1;
  while (i >= 0 && calendar[i]!.sessions > 0) { streak += 1; i -= 1; }

  // weeks (7-day buckets ending today)
  const weekCount = Math.ceil(days / 7);
  const weeks = Array.from({ length: weekCount }, (_, w) => {
    const slice = calendar.slice(Math.max(calendar.length - (weekCount - w) * 7, 0), calendar.length - (weekCount - w - 1) * 7);
    return { start: slice[0]?.date ?? "", sessions: slice.reduce((a, d) => a + d.sessions, 0), activeDays: slice.filter((d) => d.sessions > 0).length, minutes: slice.reduce((a, d) => a + d.minutes, 0) };
  });

  // areas
  const areas = VOICE_CATEGORIES.map((c) => {
    const rows = st.filter((s) => categoryOf(s.activityKey) === c);
    const sess = new Set(rows.map((r) => r.sessionId)).size;
    return { area: c, label: CATEGORY_LABEL[c], sessions: sess, minutes: minutes(rows.reduce((a, r) => a + r.seconds, 0)), weekly: Array.from({ length: Math.ceil(days / 7) }, (_, w) => {
      const lo = now.getTime() - (Math.ceil(days / 7) - w) * 7 * DAY; const hi = lo + 7 * DAY;
      return new Set(rows.filter((r) => { const t = inWin.find((x) => x.id === r.sessionId)?.startedAt.getTime() ?? 0; return t >= lo && t < hi; }).map((r) => r.sessionId)).size;
    }),
    activities: [...new Set(rows.map((r) => r.activityKey))].map((k) => ({ key: k, label: activityLabel(k), sessions: new Set(rows.filter((r) => r.activityKey === k).map((r) => r.sessionId)).size })) };
  });
  const areaTotal = areas.reduce((a, x) => a + x.sessions, 0);

  // time of day
  const tod = { morning: 0, afternoon: 0, evening: 0 };
  for (const s of inWin) { const h = hourIn(s.startedAt, tz); tod[h < 12 ? "morning" : h < 18 ? "afternoon" : "evening"] += 1; }

  // gentle trend per area: last half of the window vs the first half; needs enough sessions in each
  const half = now.getTime() - (days / 2) * DAY;
  const trends = areas.map((a) => {
    const rows = st.filter((s) => categoryOf(s.activityKey) === a.area && !noPerformance(s.activityKey) && s.confirmedMax > 0);
    const part = (r: FStep[]) => ({ n: new Set(r.map((x) => x.sessionId)).size, pct: r.reduce((x, y) => x + y.confirmedPts, 0) / Math.max(r.reduce((x, y) => x + y.confirmedMax, 0), 1) });
    const started = new Map(inWin.map((s) => [s.id, s.startedAt.getTime()]));
    const late = part(rows.filter((r) => (started.get(r.sessionId) ?? 0) >= half)); const early = part(rows.filter((r) => (started.get(r.sessionId) ?? 0) < half));
    let label: TrendLabel = "building";
    const modes = new Map(inWin.map(s => [s.id, s.mode]));
    const comparable = new Set(rows.map(r => JSON.stringify([r.activityKey, r.level, r.language, modes.get(r.sessionId)])));
    if (comparable.size === 1 && late.n >= TREND_MIN_SESSIONS && early.n >= TREND_MIN_SESSIONS) {
      const d = late.pct - early.pct; label = d >= TREND_STEP ? "higher" : d <= -TREND_STEP ? "lower" : "similar";
    }
    return { area: a.area, label: CATEGORY_LABEL[a.area as VoiceCategory], trend: label, earlySessions: early.n, lateSessions: late.n };
  });

  // same-length window just before this one, for a plain "compared with before" line
  const prevFrom = from - days * DAY;
  const prevWin = sessions.filter((s) => s.startedAt.getTime() >= prevFrom && s.startedAt.getTime() < from);
  const previous = {
    sessions: prevWin.length,
    activeDays: new Set(prevWin.map((s) => dayKey(s.startedAt, tz))).size,
    minutes: minutes(steps.filter((x) => prevWin.some((s) => s.id === x.sessionId)).reduce((a, x) => a + x.seconds, 0)),
  };
  const total = { sessions: inWin.length, activeDays: calendar.filter((d) => d.sessions > 0).length, minutes: minutes([...secBySession.values()].reduce((a, b) => a + b, 0)), voice: inWin.filter((s) => s.mode === "voice").length, completed: inWin.filter((s) => s.completedAt).length };
  const last = inWin.map((s) => s.startedAt.getTime()).sort((a, b) => b - a)[0] ?? null;

  const highlights: { id: "streak" | "tod" | "area" | "finish"; n?: number; of?: number; part?: "morning" | "afternoon" | "evening"; area?: VoiceCategory }[] = [];
  if (streak >= 2) highlights.push({ id: "streak", n: streak });
  const best = (Object.entries(tod) as [string, number][]).sort((a, b) => b[1] - a[1])[0];
  if (best && best[1] >= 3 && best[1] / Math.max(total.sessions, 1) >= 0.5) highlights.push({ id: "tod", part: best[0] as "morning" | "afternoon" | "evening" });
  const top = [...areas].sort((a, b) => b.sessions - a.sessions)[0];
  if (top && top.sessions >= 3 && areaTotal > 0) highlights.push({ id: "area", area: top.area });
  if (total.sessions >= 3 && total.completed / total.sessions >= 0.8) highlights.push({ id: "finish", n: total.completed, of: total.sessions });

  return {
    generatedAt: now.toISOString(), days, tz, synthetic: inWin.length > 0 && inWin.every((s) => s.synthetic),
    total, streakDays: streak, lastSessionAt: last ? new Date(last).toISOString() : null,
    previous, calendar, weeks, areas, timeOfDay: tod, trends, highlights,
    hasAny: sessions.length > 0,
    note: "Practice and tracking signals only. Not a diagnosis; they are meant to support a conversation, not replace one with a healthcare professional.",
  };
}

export type FamilyOverview = ReturnType<typeof buildFamilyOverview>;

/**
 * Progress over time. Product-design rationale, not clinical norms:
 *  - only independent first attempts that were confirmed (never pending, skipped or failed)
 *  - one comparable series per area: the most practised activity at one level in one language and one mode (touch or voice)
 *  - shown only with PROGRESS_MIN_WEEKS weeks of data and PROGRESS_MIN_SESSIONS sessions
 *  - "usual range" is the person's own earlier weekly mean +/- one standard deviation (latest 4 weeks excluded), never a population figure
 */
export const PROGRESS_WEEKS = 12;
export const PROGRESS_MIN_WEEKS = 6;
export const PROGRESS_MIN_SESSIONS = 12;
export const PROGRESS_LINES_PER_AREA = 3;
export type Position = "within" | "above" | "below";

export function buildProgress(sessions: FSession[], steps: FStep[], now: Date) {
  const from = now.getTime() - PROGRESS_WEEKS * 7 * DAY;
  const ids = new Map(sessions.filter((s) => !s.synthetic && s.startedAt.getTime() >= from && s.startedAt.getTime() <= now.getTime()).map((s) => [s.id, s.startedAt.getTime()]));
  const rows = steps.filter((x) => ids.has(x.sessionId) && !noPerformance(x.activityKey) && (x.indMax ?? x.confirmedMax) > 0);
  // Touch and voice are different measurements of the same activity, so a line never pools them.
  const modeOf = new Map(sessions.map((s) => [s.id, s.mode]));
  const weekOf = (t: number) => Math.min(PROGRESS_WEEKS - 1, Math.floor((t - from) / (7 * DAY)));
  const weekStart = (w: number) => new Date(from + w * 7 * DAY).toISOString().slice(0, 10);
  const blankPoints = () => Array.from({ length: PROGRESS_WEEKS }, (_, w) => ({ weekStart: weekStart(w), sessions: 0, pct: null as number | null, smooth: null as number | null }));
  type Line = { activity: string | null; activityKey: string | null; level: number | null; mode: "voice" | "screen" | null; language: string | null; status: "ready" | "building"; sessions: number; weeksWithData: number; points: { weekStart: string; sessions: number; pct: number | null; smooth: number | null }[]; band: { low: number; high: number } | null; position: Position | null };
  const emptyLine = (sessions: number): Line => ({ activity: null, activityKey: null, level: null, mode: null, language: null, status: "building", sessions, weeksWithData: 0, points: blankPoints(), band: null, position: null });
  const lineFor = (k: string, g: FStep[], n: number): Line => {
    const pts = Array.from({ length: PROGRESS_WEEKS }, () => ({ p: 0, m: 0, sess: new Set<string>() }));
    for (const r of g) { const b = pts[weekOf(ids.get(r.sessionId)!)]!; b.p += r.indPts ?? r.confirmedPts; b.m += r.indMax ?? r.confirmedMax; b.sess.add(r.sessionId); }
    const raw = pts.map((b) => (b.m > 0 ? b.p / b.m : null));
    // 3-week moving average weighted by points available, so a thin week cannot swing the line
    const smooth = pts.map((_, w) => { let p = 0, m = 0; for (let i = Math.max(0, w - 2); i <= w; i++) { p += pts[i]!.p; m += pts[i]!.m; } return pts[w]!.m > 0 && m > 0 ? p / m : null; });
    const weeksWithData = raw.filter((v) => v !== null).length;
    const points = pts.map((b, w) => ({ weekStart: weekStart(w), sessions: b.sess.size, pct: raw[w] ?? null, smooth: smooth[w] ?? null }));
    const [activity, level, language, mode] = k.split("|");
    const base: Line = { ...emptyLine(n), activity: activityLabel(activity!), activityKey: activity!, level: Number(level), mode: (mode === "voice" ? "voice" : "screen") as "voice" | "screen", language: language || null, weeksWithData, points };
    if (weeksWithData < PROGRESS_MIN_WEEKS || n < PROGRESS_MIN_SESSIONS) return base;
    // usual range = their own earlier weeks; the latest four weeks are compared against it, so a recent dip cannot widen its own range
    const RECENT = 4;
    const vals = raw.slice(0, PROGRESS_WEEKS - RECENT).filter((v): v is number => v !== null);
    if (vals.length < PROGRESS_MIN_WEEKS - 2) return base;
    const mean = vals.reduce((x, y) => x + y, 0) / vals.length;
    const sd = Math.sqrt(vals.reduce((x, y) => x + (y - mean) ** 2, 0) / vals.length);
    const band = { low: Math.max(0, mean - sd), high: Math.min(1, mean + sd) };
    const rp = pts.slice(-RECENT).reduce((x, y) => x + y.p, 0); const rm = pts.slice(-RECENT).reduce((x, y) => x + y.m, 0);
    if (rm === 0) return { ...base, status: "ready", band, position: null };
    const r = rp / rm;
    const position: Position = r > band.high ? "above" : r < band.low ? "below" : "within";
    return { ...base, status: "ready", band, position };
  };
  return VOICE_CATEGORIES.map((area) => {
    const inArea = rows.filter((r) => categoryOf(r.activityKey) === area);
    const groups = new Map<string, FStep[]>();
    for (const r of inArea) { const k = `${r.activityKey}|${r.level}|${r.language ?? ""}|${modeOf.get(r.sessionId) ?? "screen"}`; groups.set(k, [...(groups.get(k) ?? []), r]); }
    // Most practised first; a category shows up to PROGRESS_LINES_PER_AREA of them, each compared only with itself.
    const ranked = [...groups.entries()].map(([k, g]) => ({ k, g, n: new Set(g.map((x) => x.sessionId)).size })).sort((a, b) => b.n - a.n || a.k.localeCompare(b.k)).slice(0, PROGRESS_LINES_PER_AREA);
    const lines = ranked.map((x) => lineFor(x.k, x.g, x.n));
    const head: Line = lines[0] ?? emptyLine(0);
    return { area, label: CATEGORY_LABEL[area], ...head, lines };
  });
}
export type FamilyProgress = ReturnType<typeof buildProgress>;

export function buildFamilyDay(date: string, sessions: FSession[], steps: FStep[], tz: string) {
  const day = sessions.filter((s) => !s.synthetic && dayKey(s.startedAt, tz) === date).sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime());
  return {
    date, tz,
    sessions: day.map((s) => {
      const ss = steps.filter((x) => x.sessionId === s.id).sort((a, b) => a.stepIndex - b.stepIndex);
      return {
        id: s.id, startedAt: s.startedAt.toISOString(), mode: s.mode, finished: !!s.completedAt, synthetic: s.synthetic,
        minutes: minutes(ss.reduce((a, x) => a + x.seconds, 0)),
        activities: ss.map((x) => ({ key: x.activityKey, label: activityLabel(x.activityKey), area: categoryOf(x.activityKey), areaLabel: categoryOf(x.activityKey) ? CATEGORY_LABEL[categoryOf(x.activityKey)!] : null, level: noPerformance(x.activityKey) ? null : x.level, minutes: minutes(x.seconds), done: x.completed, awaitingCheck: x.awaiting > 0 })),
      };
    }),
  };
}

export async function loadFamilyFacts(pool: Pool, profileId: string, from: Date): Promise<{ sessions: FSession[]; steps: FStep[] }> {
  const s = await pool.query(
    `select id, started_at, completed_at, abandoned, mode, is_synthetic from public.bc_sessions
      where profile_id = $1 and is_synthetic = false and started_at >= $2 order by started_at desc limit 2000`, [profileId, from]);
  const sessions: FSession[] = s.rows.filter(r => !r.is_synthetic).map((r) => ({ id: r.id, startedAt: new Date(r.started_at), completedAt: r.completed_at ? new Date(r.completed_at) : null, abandoned: r.abandoned, mode: r.mode === "voice" ? "voice" : "screen", synthetic: !!r.is_synthetic }));
  if (!sessions.length) return { sessions, steps: [] };
  const t = await pool.query(
    `select st.session_id, st.step_index, st.activity_key, st.level, st.duration_seconds, st.completed, st.accuracy_pct::float8 as step_acc,
            coalesce(sum(d.points) filter (where d.status = 'confirmed'), 0)::float8 as pts,
            coalesce(sum(d.points) filter (where d.status = 'confirmed' and d.attempt_kind = 'independent_first'), 0)::float8 as ipts,
            coalesce(sum(d.max_points) filter (where d.status = 'confirmed' and d.attempt_kind = 'independent_first'), 0)::float8 as imx,
            max(s.language) as lang, count(d.id)::int as detail_count,
            coalesce(sum(d.max_points) filter (where d.status = 'confirmed'), 0)::float8 as mx,
            count(d.*) filter (where d.status = 'pending_review')::int as awaiting
       from public.bc_session_steps st join public.bc_sessions s on s.id = st.session_id left join public.bc_step_details d on d.step_id = st.id
      where st.session_id = any($1::uuid[]) group by st.id`, [sessions.map((x) => x.id)]);
  // Touch games are scored on the step (accuracy_pct, server-computed), not per detail row. Treat a completed, scored step as one independent first attempt out of 100.
  const touchIds = new Set(sessions.filter(s => s.mode === "screen").map(s => s.id));
  const stepFallback = (r: QueryResultRow) => touchIds.has(r.session_id) &&
    !noPerformance(r.activity_key) && r.detail_count === 0 && r.mx === 0 && r.awaiting === 0 && !!r.completed && r.step_acc != null;
  return { sessions, steps: t.rows.map((r) => ({ sessionId: r.session_id, stepIndex: r.step_index, activityKey: r.activity_key, level: r.level, seconds: r.duration_seconds ?? 0, completed: r.completed, confirmedPts: stepFallback(r) ? r.step_acc : r.pts, confirmedMax: stepFallback(r) ? 100 : r.mx, awaiting: r.awaiting, language: r.lang ?? "", indPts: stepFallback(r) ? r.step_acc : r.ipts, indMax: stepFallback(r) ? 100 : r.imx })) };
}
