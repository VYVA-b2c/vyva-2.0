import type { Pool } from "pg";
import { activityLabel, categoryOf, CATEGORY_LABEL, VOICE_CATEGORIES, type VoiceCategory } from "../../../../shared/brainCoachDashboard.js";

/**
 * Family view of one person's voice practice. Aggregates only: no transcripts,
 * no answer content, no answer keys. Wording describes practice and tracking
 * signals, never ability. Trend labels are product-design rationale, not norms.
 */
export interface FSession { id: string; startedAt: Date; completedAt: Date | null; abandoned: boolean; mode: "voice" | "screen"; synthetic: boolean }
export interface FStep { sessionId: string; stepIndex: number; activityKey: string; level: number; seconds: number; completed: boolean; confirmedPts: number; confirmedMax: number; awaiting: number }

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
    const rows = st.filter((s) => categoryOf(s.activityKey) === a.area && s.confirmedMax > 0);
    const part = (r: FStep[]) => ({ n: new Set(r.map((x) => x.sessionId)).size, pct: r.reduce((x, y) => x + y.confirmedPts, 0) / Math.max(r.reduce((x, y) => x + y.confirmedMax, 0), 1) });
    const started = new Map(inWin.map((s) => [s.id, s.startedAt.getTime()]));
    const late = part(rows.filter((r) => (started.get(r.sessionId) ?? 0) >= half)); const early = part(rows.filter((r) => (started.get(r.sessionId) ?? 0) < half));
    let label: TrendLabel = "building";
    if (late.n >= TREND_MIN_SESSIONS && early.n >= TREND_MIN_SESSIONS) {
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

  const highlights: { id: string; text: string }[] = [];
  if (streak >= 2) highlights.push({ id: "streak", text: `${streak} days in a row` });
  const best = (Object.entries(tod) as [string, number][]).sort((a, b) => b[1] - a[1])[0];
  if (best && best[1] >= 3 && best[1] / Math.max(total.sessions, 1) >= 0.5) highlights.push({ id: "tod", text: `Most sessions happen in the ${best[0]}` });
  const top = [...areas].sort((a, b) => b.sessions - a.sessions)[0];
  if (top && top.sessions >= 3 && areaTotal > 0) highlights.push({ id: "area", text: `${top.label} is the most practised area` });
  if (total.sessions >= 3 && total.completed / total.sessions >= 0.8) highlights.push({ id: "finish", text: `${total.completed} of ${total.sessions} sessions were finished` });

  return {
    generatedAt: now.toISOString(), days, tz, synthetic: inWin.length > 0 && inWin.every((s) => s.synthetic),
    total, streakDays: streak, lastSessionAt: last ? new Date(last).toISOString() : null,
    previous, calendar, weeks, areas, timeOfDay: tod, trends, highlights,
    hasAny: sessions.length > 0,
    note: "Practice and tracking signals only. Not a diagnosis; they are meant to support a conversation, not replace one with a healthcare professional.",
  };
}

export type FamilyOverview = ReturnType<typeof buildFamilyOverview>;

export function buildFamilyDay(date: string, sessions: FSession[], steps: FStep[], tz: string) {
  const day = sessions.filter((s) => dayKey(s.startedAt, tz) === date).sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime());
  return {
    date, tz,
    sessions: day.map((s) => {
      const ss = steps.filter((x) => x.sessionId === s.id).sort((a, b) => a.stepIndex - b.stepIndex);
      return {
        id: s.id, startedAt: s.startedAt.toISOString(), mode: s.mode, finished: !!s.completedAt, synthetic: s.synthetic,
        minutes: minutes(ss.reduce((a, x) => a + x.seconds, 0)),
        activities: ss.map((x) => ({ key: x.activityKey, label: activityLabel(x.activityKey), area: categoryOf(x.activityKey), areaLabel: categoryOf(x.activityKey) ? CATEGORY_LABEL[categoryOf(x.activityKey)!] : null, level: x.level, minutes: minutes(x.seconds), done: x.completed, awaitingCheck: x.awaiting > 0 })),
      };
    }),
  };
}

export async function loadFamilyFacts(pool: Pool, profileId: string, from: Date): Promise<{ sessions: FSession[]; steps: FStep[] }> {
  const s = await pool.query(
    `select id, started_at, completed_at, abandoned, mode, is_synthetic from public.bc_sessions
      where profile_id = $1 and started_at >= $2 order by started_at desc limit 2000`, [profileId, from]);
  const sessions: FSession[] = s.rows.map((r) => ({ id: r.id, startedAt: new Date(r.started_at), completedAt: r.completed_at ? new Date(r.completed_at) : null, abandoned: r.abandoned, mode: r.mode === "voice" ? "voice" : "screen", synthetic: !!r.is_synthetic }));
  if (!sessions.length) return { sessions, steps: [] };
  const t = await pool.query(
    `select st.session_id, st.step_index, st.activity_key, st.level, st.duration_seconds, st.completed,
            coalesce(sum(d.points) filter (where d.status = 'confirmed'), 0)::float8 as pts,
            coalesce(sum(d.max_points) filter (where d.status = 'confirmed'), 0)::float8 as mx,
            count(d.*) filter (where d.status = 'pending_review')::int as awaiting
       from public.bc_session_steps st left join public.bc_step_details d on d.step_id = st.id
      where st.session_id = any($1::uuid[]) group by st.id`, [sessions.map((x) => x.id)]);
  return { sessions, steps: t.rows.map((r) => ({ sessionId: r.session_id, stepIndex: r.step_index, activityKey: r.activity_key, level: r.level, seconds: r.duration_seconds ?? 0, completed: r.completed, confirmedPts: r.pts, confirmedMax: r.mx, awaiting: r.awaiting })) };
}
