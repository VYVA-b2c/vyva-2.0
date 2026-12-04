import type { Pool } from "pg";
import type { DashboardFilters } from "../../../../shared/brainCoachDashboard.js";
import { filtersHash } from "./filters.js";
import { snapshotPayload, type Overview } from "./service.js";

export const DEFAULT_EXPIRY_DAYS = 14;
export const MAX_EXPIRY_DAYS = 30;

export type SnapshotState = "ok" | "expired" | "revoked" | "missing";

export function snapshotState(row: { expires_at: Date | string; revoked_at: Date | string | null } | undefined, now = new Date()): SnapshotState {
  if (!row) return "missing";
  if (row.revoked_at) return "revoked";
  if (new Date(row.expires_at).getTime() <= now.getTime()) return "expired";
  return "ok";
}

export async function createSnapshot(
  pool: Pool, createdBy: string, filters: DashboardFilters, overview: Overview, title: string | undefined, days = DEFAULT_EXPIRY_DAYS, now = new Date(),
) {
  const d = Math.min(Math.max(Math.round(days), 1), MAX_EXPIRY_DAYS);
  const payload = snapshotPayload(overview);
  const expires = new Date(now.getTime() + d * 86_400_000);
  const name = (title?.trim() || `Brain Coach voice report ${filters.from} to ${filters.to}`).slice(0, 140);
  const r = await pool.query(
    `insert into public.bc_dashboard_snapshots(created_by, created_at, expires_at, title, filters, filters_hash, payload)
     values ($1, $2, $3, $4, $5::jsonb, $6, $7::jsonb) returning id, created_at, expires_at`,
    [createdBy, now, expires, name, JSON.stringify(filters), filtersHash(filters), JSON.stringify(payload)]);
  return { id: r.rows[0].id as string, title: name, createdAt: r.rows[0].created_at, expiresAt: r.rows[0].expires_at };
}

export async function getSnapshot(pool: Pool, id: string, now = new Date()) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { state: "missing" as SnapshotState };
  const r = await pool.query(`select id, title, created_at, expires_at, revoked_at, filters, filters_hash, payload, audience, min_group_size
                                from public.bc_dashboard_snapshots where id = $1`, [id]);
  const row = r.rows[0];
  const state = snapshotState(row, now);
  if (state !== "ok") return { state };
  return { state, row };
}

export async function listSnapshots(pool: Pool, now = new Date()) {
  const r = await pool.query(`select id, title, created_at, expires_at, revoked_at, filters->>'from' as "from", filters->>'to' as "to"
                                from public.bc_dashboard_snapshots order by created_at desc limit 50`);
  return r.rows.map((x) => ({ id: x.id, title: x.title, createdAt: x.created_at, expiresAt: x.expires_at, from: x.from, to: x.to,
    state: snapshotState(x, now) }));
}

export async function revokeSnapshot(pool: Pool, id: string, by: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return false;
  const r = await pool.query(`update public.bc_dashboard_snapshots set revoked_at = now(), revoked_by = $2 where id = $1 and revoked_at is null`, [id, by]);
  return (r.rowCount ?? 0) > 0;
}
