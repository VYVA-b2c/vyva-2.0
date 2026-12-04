import { z } from "zod";
import { createHash } from "node:crypto";
import { VOICE_ACTIVITIES, VOICE_CATEGORIES, type DashboardFilters } from "../../../../shared/brainCoachDashboard.js";

const DAY = 86_400_000;
export const MAX_RANGE_DAYS = 90;

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const optional = <T extends z.ZodTypeAny>(s: T) => s.optional().catch(undefined);

const schema = z.object({
  from: isoDay.optional(), to: isoDay.optional(),
  compare: z.enum(["0", "1"]).optional(),
  category: optional(z.enum(VOICE_CATEGORIES)),
  activity: optional(z.enum(VOICE_ACTIVITIES.map((a) => a.key) as [string, ...string[]])),
  level: optional(z.coerce.number().int().min(1).max(20)),
  lang: optional(z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/)),
  mode: optional(z.enum(["voice", "screen"])),
  program: optional(z.string().max(80).regex(/^[a-z0-9_]+$/)),
  version: optional(z.string().max(80).regex(/^[A-Za-z0-9._-]+$/)),
  data: optional(z.enum(["real", "synthetic", "all"])),
  device: optional(z.string().max(40).regex(/^[a-z0-9_]+$/)),
});

export class FilterError extends Error {}

/** Strict, bounded parse. Unknown keys are ignored; malformed dates are an error (no silent widening). */
export function parseFilters(query: Record<string, unknown>, now = new Date()): DashboardFilters {
  const flat: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(query)) flat[k] = Array.isArray(v) ? v[0] : v;
  const r = schema.safeParse(flat);
  if (!r.success) throw new FilterError("Invalid date filter");
  const f = r.data;
  const today = now.toISOString().slice(0, 10);
  const to = f.to ?? today;
  const from = f.from ?? new Date(Date.parse(`${to}T00:00:00Z`) - 6 * DAY).toISOString().slice(0, 10);
  const spanDays = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY + 1;
  if (!(spanDays >= 1)) throw new FilterError("'from' must not be after 'to'");
  if (spanDays > MAX_RANGE_DAYS) throw new FilterError(`Period is limited to ${MAX_RANGE_DAYS} days`);
  return {
    from, to, compare: f.compare !== "0",
    category: f.category, activity: f.activity, level: f.level, lang: f.lang, mode: f.mode,
    program: f.program, version: f.version, data: f.data ?? "real", device: f.device,
  };
}

/** [from, to) in UTC; `to` day is inclusive in the UI, so add one day. */
export function periodOf(f: DashboardFilters) {
  return { from: new Date(`${f.from}T00:00:00Z`), to: new Date(Date.parse(`${f.to}T00:00:00Z`) + DAY) };
}

export function filtersHash(f: DashboardFilters): string {
  const ordered = Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b)));
  return createHash("sha256").update(JSON.stringify(ordered)).digest("hex");
}

export const SNAPSHOT_QUERY_KEYS = new Set<string>();
