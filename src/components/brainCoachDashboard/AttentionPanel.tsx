import type { Finding } from "../../../shared/brainCoachDashboard";
import { SUPPRESSED } from "../../../shared/brainCoachDashboard";
import { dayLabel } from "./format";

const KIND: Record<Finding["kind"], string> = { content: "Content", interaction: "Interaction quality", member: "Member sessions" };
const SEV: Record<number, string> = { 1: "Act soon", 2: "Review this week", 3: "Keep an eye on" };

export function AttentionPanel({ findings, onFilter, windowLabel, limit }: {
  findings: Finding[]; onFilter: (f: NonNullable<Finding["filter"]>) => void; windowLabel: string; limit?: number;
}) {
  const shown = limit ? findings.slice(0, limit) : findings;
  return (
    <section aria-labelledby="attn-h" className="rounded-xl border border-[#eadfd5] bg-white p-4">
      <h2 id="attn-h" className="font-serif text-xl text-[#2f2135]">What needs attention?</h2>
      <p className="text-sm text-[#7d6b65]">Ordered by urgency. Each finding names its time window and sample size, and opens its evidence. Findings describe sessions, content and microphones, not people’s abilities.</p>
      {findings.length === 0 ? <p className="mt-3 rounded border border-slate-200 bg-slate-50 p-3 text-sm">Nothing needs action in {windowLabel}. Findings appear only when a sample is large enough to mean something.</p> : null}
      <ol className="mt-3 space-y-3">
        {shown.map((f) => (
          <li key={f.id} className="rounded-lg border border-[#eadfd5] p-3">
            <details>
              <summary className="cursor-pointer list-none rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple-700">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded border border-purple-200 bg-purple-50 px-2 py-0.5 text-xs font-bold text-purple-900">{KIND[f.kind]}</span>
                  <span className="rounded border border-slate-200 px-2 py-0.5 text-xs font-bold text-slate-700">{SEV[f.severity]}</span>
                </div>
                <h3 className="mt-1 text-base font-semibold text-[#2f2135]">{f.title}</h3>
                <p className="text-sm text-[#4a3b44]">{f.reason}</p>
                <p className="mt-1 text-sm font-semibold text-[#2f2135]">Next: {f.nextAction}</p>
                <p className="mt-1 text-xs text-purple-800 underline">Show evidence</p>
              </summary>
              <dl className="mt-2 grid grid-cols-1 gap-1 text-sm sm:grid-cols-2">
                <div><dt className="font-semibold">Time window</dt><dd>{dayLabel(f.window.from)} to {dayLabel(new Date(Date.parse(f.window.to) - 1).toISOString())}</dd></div>
                <div><dt className="font-semibold">Sample</dt><dd>{f.sample.n === (SUPPRESSED as unknown) ? "fewer than 5" : `${f.sample.n} of ${f.sample.d}`} {f.sample.unit}</dd></div>
                {f.evidence.map((e) => <div key={e.label}><dt className="font-semibold">{e.label}</dt><dd>{e.value}</dd></div>)}
                {f.sessionLabels.length ? <div className="sm:col-span-2"><dt className="font-semibold">Example sessions</dt><dd>{f.sessionLabels.join(", ")}</dd></div> : null}
              </dl>
              {f.filter ? <button type="button" onClick={() => onFilter(f.filter!)} className="mt-2 rounded border border-purple-300 px-3 py-1 text-sm font-semibold text-purple-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple-700">Filter the dashboard to this</button> : null}
            </details>
          </li>))}
      </ol>
      {limit && findings.length > limit ? <p className="mt-2 text-xs text-[#7d6b65]">{findings.length - limit} more below the fold on desktop.</p> : null}
    </section>
  );
}
