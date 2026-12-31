import { noPerformance } from "../../../../shared/brain-reporting.mjs";
import type { Pool, QueryResultRow } from "pg";
import {
  ALL_ACTIVITIES, type DashboardFilters, type DetailFact, type EventFact, type EventType, type SessionFact,
  type DetailStatus, type AttemptKind,
} from "../../../../shared/brainCoachDashboard.js";
import { periodOf } from "./filters.js";
import { previousPeriod } from "../../../../shared/brainCoachDashboard.js";

/**
 * Who the caller may see. Admin routes are currently global (no admin→workspace
 * mapping exists in this database), but every query below is routed through
 * this scope so a restricted caller can never read another workspace's rows.
 */
export interface Scope { workspaceIds: readonly string[] | null }
export const ALL_SCOPE: Scope = { workspaceIds: null };

type Q = { text: string; values: unknown[] };

/** Shared WHERE for session-level filters. Parameterised throughout. */
export function sessionWhere(f: DashboardFilters, scope: Scope, alias = "s", startIdx = 1): { sql: string; values: unknown[] } {
  const v: unknown[] = []; const c: string[] = [];
  const add = (val: unknown) => { v.push(val); return `$${startIdx + v.length - 1}`; };
  if (f.data === "real") c.push(`${alias}.is_synthetic = false`);
  if (f.data === "synthetic") c.push(`${alias}.is_synthetic = true`);
  if (f.mode) c.push(`${alias}.mode = ${add(f.mode)}`);
  if (f.lang) c.push(`${alias}.language ilike ${add(`${f.lang}%`)}`);
  if (f.program) c.push(`${alias}.metadata->>'program_key' = ${add(f.program)}`);
  if (f.device) c.push(`${alias}.device_type = ${add(f.device)}`);
  if (scope.workspaceIds) {
    c.push(`exists (select 1 from public.bc_member_state ms where ms.profile_id = ${alias}.profile_id and ms.workspace_id = any(${add(scope.workspaceIds)}::text[]))`);
  }
  return { sql: c.length ? c.join(" and ") : "true", values: v };
}

function activityKeys(f: DashboardFilters): string[] | null {
  if (f.activity) return [f.activity];
  if (f.category) return ALL_ACTIVITIES.filter((a) => a.category === f.category).map((a) => a.key);
  return null;
}

export function detailsQuery(f: DashboardFilters, scope: Scope, from: Date, to: Date): Q {
  const sw = sessionWhere(f, scope, "s", 3);
  const values: unknown[] = [from, to, ...sw.values];
  const c = [`st.created_at >= $1`, `st.created_at < $2`, sw.sql];
  const keys = activityKeys(f);
  if (keys) { values.push(keys); c.push(`st.activity_key = any($${values.length}::text[])`); }
  if (f.level != null) { values.push(f.level); c.push(`st.level = $${values.length}`); }
  if (f.version) { values.push(f.version); c.push(`st.content_version = $${values.length}`); }
  // Touch games are scored on the step (accuracy_pct, server-computed) and write no detail rows.
  // A completed, scored step with no details counts as one confirmed independent first attempt out of 100,
  // the same rule the family page uses.
  return {
    text: `select * from (
            select d.id as detail_id, d.step_id, d.session_id, st.activity_key, st.level, s.language,
                  coalesce(d.response_mode, s.mode) as mode, s.metadata->>'program_key' as program_key,
                  st.content_version, coalesce(st.raw_response->>'editorial_item_id', st.content_item_id::text) as item_ref,
                  s.device_type, d.status, d.points::float8 as points, d.max_points::float8 as max_points,
                  d.hint_used, d.attempt_kind, st.created_at as at, s.is_synthetic, s.profile_id
             from public.bc_step_details d
             join public.bc_session_steps st on st.id = d.step_id
             join public.bc_sessions s on s.id = d.session_id
            where ${c.join(" and ")}
            union all
            select st.id as detail_id, st.id as step_id, st.session_id, st.activity_key, st.level, s.language,
                  s.mode as mode, s.metadata->>'program_key' as program_key,
                  st.content_version, coalesce(st.raw_response->>'editorial_item_id', st.content_item_id::text) as item_ref,
                  s.device_type, 'confirmed'::text as status, st.accuracy_pct::float8 as points, 100::float8 as max_points,
                  false as hint_used, 'independent_first'::text as attempt_kind, st.created_at as at, s.is_synthetic, s.profile_id
             from public.bc_session_steps st
             join public.bc_sessions s on s.id = st.session_id
            where st.completed and st.accuracy_pct is not null and s.mode = 'screen'
              and st.activity_key not in ('curious_minds','scent_memory','breath_garden','relax_breathe')
              and not exists (select 1 from public.bc_step_details d2 where d2.step_id = st.id)
              and ${c.join(" and ")}
          ) x
          order by at desc limit 20000`,
    values,
  };
}

export function sessionsQuery(f: DashboardFilters, scope: Scope, from: Date, to: Date): Q {
  const sw = sessionWhere(f, scope, "s", 3);
  const values: unknown[] = [from, to, ...sw.values];
  const c = [`s.started_at >= $1`, `s.started_at < $2`, sw.sql];
  const keys = activityKeys(f);
  if (keys || f.level != null || f.version) {
    const sub: string[] = ["st.session_id = s.id"];
    if (keys) { values.push(keys); sub.push(`st.activity_key = any($${values.length}::text[])`); }
    if (f.level != null) { values.push(f.level); sub.push(`st.level = $${values.length}`); }
    if (f.version) { values.push(f.version); sub.push(`st.content_version = $${values.length}`); }
    c.push(`exists (select 1 from public.bc_session_steps st where ${sub.join(" and ")})`);
  }
  return {
    text: `select s.id, s.started_at, s.completed_at, s.abandoned, s.last_event_at, s.mode, s.language,
                  s.metadata->>'program_key' as program_key, s.device_type, s.is_synthetic
             from public.bc_sessions s where ${c.join(" and ")} order by s.started_at desc limit 5000`,
    values,
  };
}

const toDetail = (r: QueryResultRow): DetailFact => ({
  detailId: r.detail_id, stepId: r.step_id, sessionId: r.session_id, activityKey: r.activity_key, level: r.level,
  language: r.language, mode: r.mode, programKey: r.program_key, contentVersion: r.content_version, itemRef: r.item_ref,
  deviceType: r.device_type, status: r.status as DetailStatus, points: Number(r.points), maxPoints: Number(r.max_points),
  hintUsed: r.hint_used, attemptKind: r.attempt_kind as AttemptKind, at: new Date(r.at), synthetic: r.is_synthetic,
  profileKey: r.profile_id,
});

const toEvent = (r: QueryResultRow): EventFact => ({
  seq: Number(r.seq), eventType: r.event_type as EventType, occurredAt: new Date(r.occurred_at),
  stepIndex: r.step_index, activityKey: r.activity_key, level: r.level,
});

export async function loadDetails(pool: Pool, f: DashboardFilters, scope: Scope): Promise<DetailFact[]> {
  const cur = periodOf(f);
  const from = f.compare ? previousPeriod(cur).from : cur.from;
  const q = detailsQuery(f, scope, from, cur.to);
  return (await pool.query(q.text, q.values)).rows.map(toDetail).map(row =>
    noPerformance(row.activityKey) && row.status === "confirmed"
      ? { ...row, status: "participated" as const, points: 0, maxPoints: 0 } : row);
}

export async function loadSessions(pool: Pool, f: DashboardFilters, scope: Scope, from: Date, to: Date): Promise<SessionFact[]> {
  const q = sessionsQuery(f, scope, from, to);
  const rows = (await pool.query(q.text, q.values)).rows;
  return attachEvents(pool, rows);
}

/** Sessions that may be live or waiting, regardless of the chosen reporting period. */
export async function loadLiveCandidates(pool: Pool, f: DashboardFilters, scope: Scope, now: Date): Promise<{ sessions: SessionFact[]; pending: Map<string, number> }> {
  const sw = sessionWhere(f, scope, "s", 2);
  const keys = activityKeys(f);
  const values: unknown[] = [new Date(now.getTime() - 24 * 3_600_000), ...sw.values];
  const c = [`s.started_at >= $1`, sw.sql,
    `(( s.completed_at is null and s.abandoned = false) or exists (select 1 from public.bc_step_details d where d.session_id = s.id and d.status = 'pending_review'))`];
  if (keys) { values.push(keys); c.push(`exists (select 1 from public.bc_session_steps st where st.session_id = s.id and st.activity_key = any($${values.length}::text[]))`); }
  const rows = (await pool.query(
    `select s.id, s.started_at, s.completed_at, s.abandoned, s.last_event_at, s.mode, s.language,
            s.metadata->>'program_key' as program_key, s.device_type, s.is_synthetic
       from public.bc_sessions s where ${c.join(" and ")} order by s.started_at desc limit 500`, values)).rows;
  const sessions = await attachEvents(pool, rows);
  const ids = sessions.map((s) => s.id);
  const pending = new Map<string, number>();
  if (ids.length) {
    const p = await pool.query(
      `select session_id, count(*)::int n from public.bc_step_details where status = 'pending_review' and session_id = any($1::uuid[]) group by 1`, [ids]);
    for (const r of p.rows) pending.set(r.session_id, r.n);
  }
  return { sessions, pending };
}

async function attachEvents(pool: Pool, rows: QueryResultRow[]): Promise<SessionFact[]> {
  const ids = rows.map((r) => r.id);
  const byS = new Map<string, EventFact[]>();
  if (ids.length) {
    const ev = await pool.query(
      `select session_id, seq, event_type, occurred_at, step_index, activity_key, level
         from public.bc_session_events where session_id = any($1::uuid[]) order by seq`, [ids]);
    for (const r of ev.rows) byS.set(r.session_id, [...(byS.get(r.session_id) ?? []), toEvent(r)]);
  }
  return rows.map((r) => {
    const events = byS.get(r.id) ?? [];
    const lastStep = [...events].reverse().find((e) => e.activityKey);
    return {
      id: r.id, startedAt: new Date(r.started_at), completedAt: r.completed_at ? new Date(r.completed_at) : null,
      abandoned: r.abandoned, lastEventAt: r.last_event_at ? new Date(r.last_event_at) : null,
      mode: r.mode, language: r.language, programKey: r.program_key, deviceType: r.device_type, synthetic: r.is_synthetic,
      events, currentActivityKey: lastStep?.activityKey ?? null, currentLevel: lastStep?.level ?? null,
      currentStepIndex: lastStep?.stepIndex ?? null, stepsPlanned: null,
    };
  });
}

export async function maxEventSeq(pool: Pool): Promise<number> {
  const r = await pool.query(`select coalesce(max(seq), 0)::bigint as m from public.bc_session_events`);
  return Number(r.rows[0].m);
}
