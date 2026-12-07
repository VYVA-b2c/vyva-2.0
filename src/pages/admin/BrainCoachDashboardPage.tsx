import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import AdminMenu from "./AdminMenu";
import AdminPageHeader from "./AdminPageHeader";
import { AttentionPanel } from "@/components/brainCoachDashboard/AttentionPanel";
import { ChangePanel } from "@/components/brainCoachDashboard/ChangePanel";
import { DailyChart, OutcomeChart, ParticipationChart } from "@/components/brainCoachDashboard/Charts";
import { FilterPanel } from "@/components/brainCoachDashboard/FilterPanel";
import { InventoryPanel } from "@/components/brainCoachDashboard/InventoryPanel";
import { LivePanel, StatusBadge } from "@/components/brainCoachDashboard/LivePanel";
import { SessionSheet } from "@/components/brainCoachDashboard/SessionSheet";
import { SharePanel } from "@/components/brainCoachDashboard/SharePanel";
import { dayLabel } from "@/components/brainCoachDashboard/format";
import { useLiveFeed } from "@/hooks/useLiveFeed";
import {
  getJson, isNarrowed, NARROWING_KEYS, paramsFromSearch, type InventoryResponse, type LiveResponse, type OverviewResponse,
} from "@/lib/brainCoachDashboardApi";

function useIsDesktop() {
  const q = "(min-width: 768px)";
  const [m, setM] = useState(() => typeof window !== "undefined" && window.matchMedia?.(q).matches);
  useEffect(() => { const mq = window.matchMedia?.(q); if (!mq) return; const h = () => setM(mq.matches); mq.addEventListener("change", h); return () => mq.removeEventListener("change", h); }, []);
  return m;
}

export default function BrainCoachDashboardPage() {
  const [search, setSearch] = useSearchParams();
  const navigate = useNavigate();
  const desktop = useIsDesktop();
  const params = useMemo(() => paramsFromSearch(search), [search]);
  const key = params.toString();
  const narrowed = isNarrowed(params);
  const activeCount = NARROWING_KEYS.filter((k) => params.has(k)).length + (params.get("data") ? 1 : 0);

  const setParam = useCallback((k: string, v: string) => {
    const next = new URLSearchParams(search);
    if (v) next.set(k, v); else next.delete(k);
    setSearch(next, { replace: true });
  }, [search, setSearch]);
  const reset = useCallback(() => setSearch(new URLSearchParams(), { replace: true }), [setSearch]);

  // overview + inventory: loaded on filter change, refreshed every minute (bounded) and after a review
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [inv, setInv] = useState<InventoryResponse | null>(null);
  const [invError, setInvError] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const c = new AbortController();
    getJson<OverviewResponse>("/overview", params, c.signal).then((o) => { setOverview(o); setOverviewError(null); })
      .catch((e) => { if (!c.signal.aborted) setOverviewError(e instanceof Error ? e.message : "Could not load"); });
    getJson<InventoryResponse>("/inventory", params, c.signal).then((i) => { setInv(i); setInvError(false); })
      .catch(() => { if (!c.signal.aborted) setInvError(true); });
    return () => c.abort();
  }, [key, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setInterval(() => { if (!document.hidden) setTick((n) => n + 1); }, 60_000); return () => clearInterval(t); }, []);

  const fetchLive = useCallback((signal: AbortSignal) => getJson<LiveResponse>("/live", params, signal), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const feed = useLiveFeed(fetchLive, key);

  const [openSession, setOpenSession] = useState<string | null>(null);
  const onFilterFinding = (f: { activity?: string; level?: number; device?: string }) => {
    const next = new URLSearchParams(search);
    if (f.activity) next.set("activity", f.activity); if (f.level) next.set("level", String(f.level)); if (f.device) next.set("device", f.device);
    setSearch(next, { replace: true });
  };

  const periodLabel = overview ? `${dayLabel(overview.period.from)} to ${dayLabel(new Date(Date.parse(overview.period.to) - 1).toISOString())}` : "this period";
  const startedTotal = overview?.dailySeries.reduce((a, d) => a + d.started, 0) ?? 0;
  const counts = feed.data?.counts;
  const summary = counts ? [
    counts.needsReview ? `${counts.needsReview} ${counts.needsReview === 1 ? "response needs" : "responses need"} review` : null,
    counts.technical ? `${counts.technical} ${counts.technical === 1 ? "session has" : "sessions have"} a technical issue` : null,
    `${counts.live} in progress`,
  ].filter(Boolean).join(" · ") : null;

  return (
    <main className="min-h-screen bg-[#f7f2eb] px-4 py-6 text-[#2f2135] sm:px-6 lg:px-8">
      <div className="mx-auto max-w-[1400px] space-y-4">
        <AdminPageHeader title="Brain Coach voice dashboard" subtitle="What is happening in voice sessions now, what members are practising, and where the team needs to act. Development preview." />
        <AdminMenu />

        <div className="flex flex-wrap items-center gap-3">
          <StatusBadge status={feed.status} lastUpdated={feed.lastUpdated} error={feed.error} onRetry={feed.retry} />
          <span className="text-sm text-[#7d6b65]">Period: {periodLabel}</span>
        </div>
        {summary ? <p className="rounded-lg border border-[#eadfd5] bg-white px-3 py-2 text-base font-semibold md:hidden" aria-live="polite">{summary}</p> : null}

        {overview?.includesSynthetic ? (
          <p role="note" className="rounded-lg border border-fuchsia-300 bg-fuchsia-50 px-3 py-2 text-sm font-semibold text-fuchsia-900">Synthetic demonstration data is included in this view. Synthetic sessions are labelled and are not member activity.</p>
        ) : null}

        <div className="flex flex-wrap items-start justify-between gap-3">
          <FilterPanel params={params} setParam={setParam} reset={reset} activeCount={activeCount} />
          <SharePanel params={params} />
        </div>

        {overviewError ? (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            The overview could not be loaded: {overviewError}. This is a connection or access problem, not an empty dashboard.{" "}
            <button type="button" className="font-semibold underline" onClick={() => setTick((n) => n + 1)}>Try again</button>
          </div>) : null}

        {/* urgent first on a phone, side by side on a desk */}
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="order-2 lg:order-1 lg:col-span-2">
            <LivePanel live={feed.data} status={feed.status} narrowed={narrowed} onReset={reset} onOpen={setOpenSession} failed={feed.status === "stopped" || (feed.status === "reconnecting" && !feed.data)} />
          </div>
          <div className="order-1 lg:order-2">
            <AttentionPanel findings={overview?.findings ?? []} onFilter={onFilterFinding} windowLabel={periodLabel} limit={desktop ? undefined : 3} />
          </div>
        </div>

        {overview && startedTotal === 0 ? (
          <section className="rounded-xl border border-slate-200 bg-white p-4 text-sm" aria-label="No sessions in this view">
            {narrowed ? (
              <p>No sessions match these filters in {periodLabel}. <button type="button" className="font-semibold text-purple-800 underline" onClick={reset}>Reset filters</button></p>
            ) : overview.filters.data === "real" && overview.availability.real === 0 ? (
              <p>No real voice sessions have been recorded in Development in the last 90 days. {overview.availability.synthetic} synthetic demonstration sessions exist. <button type="button" className="font-semibold text-purple-800 underline" onClick={() => setParam("data", "synthetic")}>Show synthetic demonstration data</button></p>
            ) : (
              <p>A quiet period: no voice sessions started in {periodLabel}. Nothing is wrong; the connection is {feed.status === "live" ? "healthy" : "not confirmed"}.</p>
            )}
          </section>) : null}

        {overview && startedTotal > 0 ? (
          <>
            <ChangePanel o={overview} />
            <div className="grid gap-4 lg:grid-cols-3">
              <DailyChart series={overview.dailySeries} />
              <ParticipationChart rows={overview.participation} />
              <OutcomeChart rows={overview.scoreByActivity} />
            </div>
          </>) : null}

        {!overview && !overviewError ? <p className="text-sm">Loading overview…</p> : null}
        <InventoryPanel inv={inv} error={invError} />

        <footer className="pb-6 text-xs text-[#7d6b65]">
          Tracking signals describe sessions, content and microphones. They are not a diagnosis and are not an overall score of anyone. Metric definitions: <code>docs/brain-coach-dashboard/metric-dictionary.md</code>.
          <button type="button" className="ml-2 underline" onClick={() => navigate("/admin")}>Back to admin</button>
        </footer>
      </div>
      <SessionSheet id={openSession} onClose={() => setOpenSession(null)} onChanged={() => { setTick((n) => n + 1); feed.retry(); }} />
    </main>
  );
}
