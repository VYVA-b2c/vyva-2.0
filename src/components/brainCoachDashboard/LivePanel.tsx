import { useEffect, useState } from "react";
import type { LiveRow } from "../../../shared/brainCoachDashboard";
import { activityLabel } from "../../../shared/brainCoachDashboard";
import type { FeedStatus } from "@/hooks/useLiveFeed";
import type { LiveResponse } from "@/lib/brainCoachDashboardApi";
import { clock, mmss, STATE_GLYPH, STATE_LABEL, STATE_TONE } from "./format";

export function StatusBadge({ status, lastUpdated, error, onRetry }: { status: FeedStatus; lastUpdated: Date | null; error: string | null; onRetry: () => void }) {
  const t = lastUpdated ? clock(lastUpdated) : "—";
  const view = {
    loading: { glyph: "…", text: "Loading live view", cls: "border-slate-200 bg-slate-50 text-slate-700" },
    live: { glyph: "●", text: `Live · updated ${t}`, cls: "border-emerald-300 bg-emerald-50 text-emerald-900" },
    reconnecting: { glyph: "⟳", text: `Reconnecting… last updated ${t}`, cls: "border-amber-300 bg-amber-50 text-amber-900" },
    paused: { glyph: "⏸", text: `Paused while this tab is hidden · last updated ${t}`, cls: "border-slate-200 bg-slate-50 text-slate-700" },
    stopped: { glyph: "○", text: `Last updated ${t} · connection lost`, cls: "border-red-200 bg-red-50 text-red-800" },
  }[status];
  return (
    <div className={`inline-flex flex-wrap items-center gap-2 rounded-full border px-3 py-1 text-sm font-semibold ${view.cls}`} role="status" aria-live="polite">
      <span aria-hidden="true">{view.glyph}</span><span>{view.text}</span>
      {(status === "stopped" || status === "reconnecting") && error ? <span className="sr-only">{error}</span> : null}
      {status === "stopped" ? <button type="button" onClick={onRetry} className="rounded underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700">Try again</button> : null}
    </div>
  );
}

function StateChip({ state }: { state: string }) {
  return <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-bold ${STATE_TONE[state]}`}><span aria-hidden="true">{STATE_GLYPH[state]}</span>{STATE_LABEL[state]}</span>;
}

/** Elapsed time ticks locally between polls so the page does not need to re-render rows from the server. */
function useNow(ms = 1000) { const [n, setN] = useState(Date.now()); useEffect(() => { const t = setInterval(() => setN(Date.now()), ms); return () => clearInterval(t); }, [ms]); return n; }

export function LivePanel({ live, status, narrowed, onReset, onOpen, failed }: {
  live: LiveResponse | null; status: FeedStatus; narrowed: boolean; onReset: () => void; onOpen: (id: string) => void; failed: boolean;
}) {
  const now = useNow();
  const rows = live?.rows ?? [];
  return (
    <section aria-labelledby="now-h" className="rounded-xl border border-[#eadfd5] bg-white p-4">
      <h2 id="now-h" className="font-serif text-xl text-[#2f2135]">What’s happening now?</h2>
      <p className="text-sm text-[#7d6b65]">A session counts as live while the engine has reported activity in the last 15 minutes. Quieter sessions drop off; unfinished ones stay in the period totals.</p>
      {live ? (
        <p className="mt-2 text-sm font-semibold text-[#2f2135]" aria-live="polite">
          {live.counts.live} {live.counts.live === 1 ? "session" : "sessions"} in progress · {live.counts.needsReview} {live.counts.needsReview === 1 ? "response needs" : "responses need"} review · {live.counts.technical} with a technical issue
        </p>
      ) : null}
      {!live && failed ? <p className="mt-3 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">The live view could not be loaded. This is a connection problem, not a quiet day.</p> : null}
      {!live && !failed ? <p className="mt-3 text-sm text-[#7d6b65]">Loading…</p> : null}
      {live && rows.length === 0 ? (
        narrowed
          ? <div className="mt-3 rounded border border-slate-200 bg-slate-50 p-3 text-sm">No live sessions match these filters. <button type="button" onClick={onReset} className="font-semibold text-purple-800 underline">Reset filters</button></div>
          : <p className="mt-3 rounded border border-slate-200 bg-slate-50 p-3 text-sm text-[#2f2135]">{status === "live" ? "Quiet right now: no voice sessions are in progress and nothing is waiting. The connection is healthy." : "No live sessions in the last update."}</p>
      ) : null}
      {rows.length > 0 ? (
        <>
          {/* desktop table */}
          <div className="mt-3 hidden overflow-x-auto md:block">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Sessions in progress or waiting for an outcome</caption>
              <thead><tr className="border-b border-[#eadfd5] text-xs uppercase tracking-wide text-[#7d6b65]">
                <th scope="col" className="py-2 pr-3">Session</th><th scope="col" className="pr-3">Activity</th><th scope="col" className="pr-3">Level</th>
                <th scope="col" className="pr-3">Stage</th><th scope="col" className="pr-3">Elapsed</th><th scope="col" className="pr-3">Last update</th><th scope="col">State</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-b border-[#f3ece5]">
                    <th scope="row" className="py-2 pr-3 font-semibold">
                      <button type="button" onClick={() => onOpen(r.id)} className="rounded text-purple-800 underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple-700">{r.label}</button>
                      {r.synthetic ? <span className="ml-2 rounded bg-fuchsia-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-fuchsia-900">Synthetic</span> : null}
                    </th>
                    <td className="pr-3">{r.activityKey ? activityLabel(r.activityKey) : "—"}</td><td className="pr-3">{r.level ?? "—"}</td>
                    <td className="pr-3">{r.stage}</td>
                    <td className="pr-3">{mmss(Math.max(0, Math.round((now - Date.parse(r.startedAt)) / 1000)))}</td>
                    <td className="pr-3">{clock(r.lastUpdateAt)}</td>
                    <td><StateChip state={r.state} /><span className="sr-only">. {r.stateEvidence}</span></td>
                  </tr>))}
              </tbody>
            </table>
          </div>
          {/* mobile cards */}
          <ul className="mt-3 space-y-2 md:hidden">
            {rows.map((r) => (
              <li key={r.id} className="rounded-lg border border-[#eadfd5] p-3">
                <div className="flex items-center justify-between gap-2">
                  <button type="button" onClick={() => onOpen(r.id)} className="rounded font-semibold text-purple-800 underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple-700">{r.label}</button>
                  <StateChip state={r.state} />
                </div>
                <p className="mt-1 text-sm">{r.activityKey ? activityLabel(r.activityKey) : "—"} · level {r.level ?? "—"}</p>
                <p className="text-xs text-[#7d6b65]">{r.stage} · elapsed {mmss(Math.max(0, Math.round((now - Date.parse(r.startedAt)) / 1000)))} · updated {clock(r.lastUpdateAt)}</p>
                <p className="mt-1 text-xs text-[#7d6b65]">{r.stateEvidence}{r.synthetic ? " · Synthetic demonstration" : ""}</p>
              </li>))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
