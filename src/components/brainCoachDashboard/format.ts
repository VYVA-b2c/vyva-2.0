import type { Ratio } from "../../../shared/brainCoachDashboard";
import type { AnyRatio } from "@/lib/brainCoachDashboardApi";

export const pct = (x: number | null | undefined) => (x == null ? "n/a" : `${Math.round(x * 100)}%`);

/** Counts and denominators always come with the percentage: "7 of 12 · 58%". */
export function ratioText(r: AnyRatio | null | undefined): string {
  if (!r) return "n/a";
  if (typeof r.n === "string") return "fewer than 5";
  if (r.d === 0) return "no data yet";
  return `${r.n} of ${r.d} · ${pct((r as Ratio).pct)}`;
}

export function deltaText(cur: Ratio, prev: Ratio | null | undefined): string | null {
  if (!prev) return null;
  if (cur.pct == null || prev.pct == null) return "No comparison: not enough data in one of the periods";
  const d = Math.round((cur.pct - prev.pct) * 100);
  const dir = d === 0 ? "No change" : d > 0 ? `Up ${d} points` : `Down ${Math.abs(d)} points`;
  return `${dir} from ${pct(prev.pct)} (${prev.n} of ${prev.d}) in the previous period`;
}

export const mmss = (s: number) => `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
export const clock = (iso: string | Date) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
export const dayLabel = (iso: string) => new Date(iso).toLocaleDateString([], { day: "numeric", month: "short" });
export const age = (iso: string, now = Date.now()) => {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : `${Math.round(s / 3600)} h ago`;
};

export const STATE_LABEL: Record<string, string> = {
  in_progress: "In progress", listening: "Listening", answering: "Answering", awaiting_review: "Awaiting review",
  disconnected: "Disconnected", technical_issue: "Technical issue", completed: "Completed", abandoned: "Ended early", stale: "No recent activity",
};
/** Shape glyph + text, so state never relies on colour alone. */
export const STATE_GLYPH: Record<string, string> = {
  in_progress: "●", listening: "◉", answering: "◆", awaiting_review: "⏳", disconnected: "⚠", technical_issue: "⚠", completed: "✓", abandoned: "–", stale: "○",
};
export const STATE_TONE: Record<string, string> = {
  in_progress: "border-sky-200 bg-sky-50 text-sky-900", listening: "border-emerald-200 bg-emerald-50 text-emerald-900",
  answering: "border-emerald-200 bg-emerald-50 text-emerald-900", awaiting_review: "border-amber-300 bg-amber-50 text-amber-900",
  disconnected: "border-red-200 bg-red-50 text-red-800", technical_issue: "border-red-200 bg-red-50 text-red-800",
  completed: "border-slate-200 bg-slate-50 text-slate-700", abandoned: "border-slate-200 bg-slate-50 text-slate-700", stale: "border-slate-200 bg-slate-50 text-slate-600",
};
