import { apiFetch } from "@/lib/queryClient";
import type { Contribution, DashboardFilters, Finding, Headline, LiveRow, Ratio } from "../../shared/brainCoachDashboard";

export const API = "/api/admin/brain-coach-dashboard";

export type Suppressed = { n: "fewer than 5"; d: "fewer than 5"; pct: null };
export type AnyRatio = Ratio | Suppressed;

export interface OverviewResponse {
  generatedAt: string;
  filters: DashboardFilters;
  period: { from: string; to: string };
  previousPeriod: { from: string; to: string } | null;
  includesSynthetic: boolean;
  headline: Headline;
  previous: Headline | null;
  participation: { category: string; label: string; sessions: number; sessionsOfStarted: Ratio; responses: number }[];
  previousParticipation: OverviewResponse["participation"] | null;
  contributions: Record<"independentCorrect" | "hintUse" | "unresolved", Contribution[]>;
  findings: Finding[];
  scoreByActivity: { activityKey: string; label: string; category: string; confirmedPoints: number; confirmedMax: number; pending: number; skipped: number; technical: number; scored: boolean }[];
  dailySeries: { day: string; started: number; completed: number }[];
  availability: { real: number; synthetic: number };
}

export interface LiveResponse {
  generatedAt: string; cursor: number; rows: LiveRow[];
  counts: { live: number; needsReview: number; technical: number; waitingForOutcome: number };
}

export interface InventoryResponse {
  available: boolean;
  rows: { activityKey: string; label: string; category: string; stored: number; distinctServed: number; note: string | null;
    locales: { locale: string; version: string; items: number; reviewStatus: string }[] }[];
}

export class ApiError extends Error { constructor(public status: number, message: string) { super(message); } }

export async function getJson<T>(path: string, params?: URLSearchParams, signal?: AbortSignal): Promise<T> {
  const url = `${API}${path}${params && params.toString() ? `?${params}` : ""}`;
  const res = await apiFetch(url, { signal, headers: { Accept: "application/json" } });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try { msg = (await res.json()).error ?? msg; } catch { /* keep default */ }
    throw new ApiError(res.status, msg);
  }
  return res.json() as Promise<T>;
}
export async function postJson<T>(path: string, body: unknown, params?: URLSearchParams): Promise<T> {
  const url = `${API}${path}${params && params.toString() ? `?${params}` : ""}`;
  const res = await apiFetch(url, { method: "POST", body: JSON.stringify(body) });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try { msg = (await res.json()).error ?? msg; } catch { /* keep default */ }
    throw new ApiError(res.status, msg);
  }
  return res.json() as Promise<T>;
}

/** URL ⇄ filters. The URL is the source of truth so a colleague opens the same view. */
export const FILTER_PARAM_KEYS = ["from", "to", "compare", "category", "activity", "level", "lang", "mode", "program", "version", "data", "device"] as const;

export function paramsFromSearch(search: URLSearchParams): URLSearchParams {
  const out = new URLSearchParams();
  for (const k of FILTER_PARAM_KEYS) { const v = search.get(k); if (v) out.set(k, v); }
  return out;
}
/** Filters that narrow the view (period/compare/data are context, not narrowing). */
export const NARROWING_KEYS = ["category", "activity", "level", "lang", "mode", "program", "version", "device"] as const;
export const isNarrowed = (p: URLSearchParams) => NARROWING_KEYS.some((k) => p.has(k));
