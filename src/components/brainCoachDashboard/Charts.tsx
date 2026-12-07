import type { ReactNode } from "react";
import { dayLabel, pct, ratioText } from "./format";
import type { OverviewResponse } from "@/lib/brainCoachDashboardApi";

/** Every chart: a question as its title, a visible unit, and a table equivalent. */
function ChartShell({ id, question, unit, children, table }: { id: string; question: string; unit: string; children: ReactNode; table: ReactNode }) {
  return (
    <figure aria-labelledby={`${id}-q`} className="rounded-xl border border-[#eadfd5] bg-white p-4">
      <figcaption>
        <h3 id={`${id}-q`} className="text-base font-semibold text-[#2f2135]">{question}</h3>
        <p className="text-xs font-semibold text-[#7d6b65]">Unit: {unit}</p>
      </figcaption>
      <div className="mt-3">{children}</div>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer rounded font-semibold text-purple-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple-700">View as table</summary>
        <div className="mt-2 overflow-x-auto">{table}</div>
      </details>
    </figure>
  );
}
const th = "px-2 py-1 text-left text-xs font-bold uppercase tracking-wide text-[#7d6b65]";
const td = "px-2 py-1 text-sm text-[#2f2135]";

export function DailyChart({ series }: { series: OverviewResponse["dailySeries"] }) {
  const max = Math.max(1, ...series.map((d) => d.started));
  const total = series.reduce((a, d) => a + d.started, 0);
  return (
    <ChartShell id="daily" question="Are members starting and finishing voice sessions each day?" unit="sessions per day (started and completed)"
      table={<table className="w-full"><caption className="sr-only">Sessions started and completed per day</caption>
        <thead><tr><th className={th}>Day</th><th className={th}>Started</th><th className={th}>Completed</th></tr></thead>
        <tbody>{series.map((d) => <tr key={d.day}><td className={td}>{dayLabel(d.day)}</td><td className={td}>{d.started}</td><td className={td}>{d.completed}</td></tr>)}</tbody></table>}>
      {total === 0 ? <p className="text-sm text-[#7d6b65]">No sessions started in this period.</p> : (
        <div className="flex h-36 items-end gap-1" aria-hidden="true">
          {series.map((d) => (
            <div key={d.day} className="flex h-full min-w-0 flex-1 flex-col justify-end" title={`${dayLabel(d.day)}: ${d.completed} of ${d.started} completed`}>
              <div className="relative w-full rounded-t border border-purple-300 bg-white" style={{ height: `${(d.started / max) * 100}%` }}>
                <div className="absolute bottom-0 w-full bg-purple-700" style={{ height: d.started ? `${(d.completed / d.started) * 100}%` : 0 }} />
              </div>
              <span className="mt-1 truncate text-center text-[10px] text-[#7d6b65]">{dayLabel(d.day).split(" ")[0]}</span>
            </div>
          ))}
        </div>
      )}
      <p className="mt-2 text-xs text-[#7d6b65]"><span className="inline-block h-2 w-3 border border-purple-300 align-middle" aria-hidden="true" /> Started · <span className="inline-block h-2 w-3 bg-purple-700 align-middle" aria-hidden="true" /> Completed (filled part of each bar)</p>
    </ChartShell>
  );
}

export function ParticipationChart({ rows }: { rows: OverviewResponse["participation"] }) {
  return (
    <ChartShell id="part" question="Which categories are members practising?" unit="sessions with at least one response, out of sessions started"
      table={<table className="w-full"><caption className="sr-only">Participation by category</caption>
        <thead><tr><th className={th}>Category</th><th className={th}>Sessions</th><th className={th}>Of started</th><th className={th}>Responses</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.category}><td className={td}>{r.label}</td><td className={td}>{r.sessions}</td><td className={td}>{ratioText(r.sessionsOfStarted)}</td><td className={td}>{r.responses}</td></tr>)}</tbody></table>}>
      <ul className="space-y-2">
        {rows.map((r) => (
          <li key={r.category}>
            <div className="flex items-baseline justify-between text-sm"><span className="font-semibold text-[#2f2135]">{r.label}</span><span className="text-[#7d6b65]">{ratioText(r.sessionsOfStarted)}</span></div>
            <div className="mt-1 h-3 rounded bg-slate-100" aria-hidden="true"><div className="h-3 rounded bg-purple-700" style={{ width: `${(r.sessionsOfStarted.pct ?? 0) * 100}%` }} /></div>
          </li>
        ))}
      </ul>
    </ChartShell>
  );
}

const OUTCOME = [
  { key: "confirmedMax", label: "Confirmed", cls: "bg-purple-700" },
  { key: "pending", label: "Awaiting review", cls: "bg-[repeating-linear-gradient(45deg,#d97706,#d97706_4px,#fff_4px,#fff_8px)]" },
  { key: "skipped", label: "Skipped", cls: "bg-[radial-gradient(#64748b_1px,transparent_1px)] [background-size:5px_5px] bg-slate-100" },
  { key: "technical", label: "Technical failure", cls: "bg-[repeating-linear-gradient(-45deg,#b91c1c,#b91c1c_4px,#fff_4px,#fff_8px)]" },
] as const;

export function OutcomeChart({ rows }: { rows: OverviewResponse["scoreByActivity"] }) {
  const items = rows.filter((r) => r.scored);
  return (
    <ChartShell id="outcome" question="How were responses saved, activity by activity?" unit="responses; confirmed points are counted separately from review, skipped and technical outcomes"
      table={<table className="w-full"><caption className="sr-only">Response outcomes by activity</caption>
        <thead><tr><th className={th}>Activity</th><th className={th}>Confirmed points</th><th className={th}>Awaiting review</th><th className={th}>Skipped</th><th className={th}>Technical failures</th></tr></thead>
        <tbody>{items.map((r) => <tr key={r.activityKey}><td className={td}>{r.label}</td><td className={td}>{r.confirmedPoints} of {r.confirmedMax} confirmed points ({pct(r.confirmedMax ? r.confirmedPoints / r.confirmedMax : null)})</td><td className={td}>{r.pending}</td><td className={td}>{r.skipped}</td><td className={td}>{r.technical}</td></tr>)}</tbody></table>}>
      <ul className="space-y-3">
        {items.map((r) => {
          const parts = [r.confirmedMax, r.pending, r.skipped, r.technical]; const sum = parts.reduce((a, b) => a + b, 0);
          return (
            <li key={r.activityKey}>
              <div className="text-sm font-semibold text-[#2f2135]">{r.label}</div>
              {sum === 0 ? <p className="text-xs text-[#7d6b65]">No responses in this period.</p> : (
                <div className="mt-1 flex h-4 overflow-hidden rounded border border-slate-200" aria-hidden="true">
                  {parts.map((v, i) => v ? <div key={i} className={OUTCOME[i]!.cls} style={{ width: `${(v / sum) * 100}%` }} /> : null)}
                </div>
              )}
              <p className="mt-0.5 text-xs text-[#7d6b65]">{r.confirmedPoints} of {r.confirmedMax} confirmed points · {r.pending} awaiting review · {r.skipped} skipped · {r.technical} technical</p>
            </li>
          );
        })}
      </ul>
      <p className="mt-3 text-xs text-[#7d6b65]">Solid = confirmed · diagonal stripes (amber) = awaiting review · dots = skipped · reverse stripes (red) = technical failure. Curious Minds is participation-only, so it has no accuracy and is not drawn here.</p>
    </ChartShell>
  );
}
