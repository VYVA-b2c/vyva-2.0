import { useState } from "react";
import type { Headline, Ratio } from "../../../shared/brainCoachDashboard";
import type { OverviewResponse } from "@/lib/brainCoachDashboardApi";
import { deltaText, pct, ratioText } from "./format";

type Key = "independentCorrect" | "hintUse" | "unresolved";
interface Card { id: string; title: string; ratio: Ratio; prev: Ratio | null; rule: string; drill?: Key }

export function ChangePanel({ o }: { o: OverviewResponse }) {
  const [open, setOpen] = useState<Key | null>(null);
  const h: Headline = o.headline; const p = o.previous;
  const cards: Card[] = [
    { id: "completed", title: "Completed sessions", ratio: h.completedSessions, prev: p?.completedSessions ?? null, rule: "Sessions finished out of sessions started in the period." },
    { id: "indep", title: "Independent correct responses", ratio: h.independentCorrect, prev: p?.independentCorrect ?? null, drill: "independentCorrect",
      rule: "Full-credit responses out of confirmed first attempts made without a hint. Repeats, assisted attempts, responses awaiting review, skipped and technical failures are not in the denominator." },
    { id: "hint", title: "Hint use", ratio: h.hintUse, prev: p?.hintUse ?? null, drill: "hintUse", rule: "Responses where a hint was used out of responses that were confirmed or are awaiting review." },
    { id: "unres", title: "Unresolved responses", ratio: h.unresolved, prev: p?.unresolved ?? null, drill: "unresolved", rule: "Responses awaiting review out of all responses saved in the period. These are not counted as errors." },
  ];
  return (
    <section aria-labelledby="chg-h" className="rounded-xl border border-[#eadfd5] bg-white p-4">
      <h2 id="chg-h" className="font-serif text-xl text-[#2f2135]">What has changed?</h2>
      <p className="text-sm text-[#7d6b65]">{o.previousPeriod ? "Compared with the preceding period of the same length." : "Comparison is switched off."} Counts and denominators are always shown with percentages.</p>
      <ul className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((c) => (
          <li key={c.id} className="rounded-lg border border-[#eadfd5] p-3">
            <h3 className="text-sm font-semibold text-[#4a3b44]">{c.title}</h3>
            <p className="mt-1 text-2xl font-bold text-[#2f2135]">{c.ratio.d === 0 ? "—" : pct(c.ratio.pct)}</p>
            <p className="text-sm text-[#2f2135]">{ratioText(c.ratio)}</p>
            {deltaText(c.ratio, c.prev) ? <p className="mt-1 text-xs text-[#7d6b65]">{deltaText(c.ratio, c.prev)}</p> : null}
            <details className="mt-1"><summary className="cursor-pointer text-xs text-purple-800 underline">How this is counted</summary><p className="mt-1 text-xs text-[#4a3b44]">{c.rule}</p></details>
            {c.drill ? <button type="button" aria-expanded={open === c.drill} onClick={() => setOpen(open === c.drill ? null : c.drill!)} className="mt-2 rounded border border-purple-300 px-2 py-1 text-xs font-semibold text-purple-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple-700">{open === c.drill ? "Hide what contributed" : "What contributed?"}</button> : null}
          </li>))}
      </ul>
      <p className="mt-3 text-sm text-[#2f2135]">Also in this period: <strong>{h.skipped}</strong> skipped · <strong>{h.technicalFailures}</strong> technical failures · <strong>{h.pendingReview}</strong> awaiting review · <strong>{h.confirmedPoints}</strong> confirmed points. Partial credit is kept: {ratioText(h.independentPoints)} of independent points.</p>
      {open ? (
        <div className="mt-3 overflow-x-auto rounded-lg border border-purple-200 bg-purple-50/40 p-3">
          <h3 className="text-sm font-semibold">Which activities and levels moved this number</h3>
          {o.contributions[open].length === 0 ? <p className="text-sm">No responses in either period.</p> : (
            <table className="mt-2 w-full text-left text-sm">
              <caption className="sr-only">Contribution by activity and level</caption>
              <thead><tr className="text-xs uppercase text-[#7d6b65]"><th scope="col" className="py-1 pr-3">Activity</th><th scope="col" className="pr-3">Level</th><th scope="col" className="pr-3">This period</th><th scope="col" className="pr-3">Previous</th><th scope="col">Change</th></tr></thead>
              <tbody>{o.contributions[open].map((c) => (
                <tr key={`${c.activityKey}-${c.level}`} className="border-t border-purple-100">
                  <th scope="row" className="py-1 pr-3 font-semibold">{c.activityLabel}</th><td className="pr-3">{c.level}</td>
                  <td className="pr-3">{ratioText(c.current)}</td><td className="pr-3">{ratioText(c.previous)}</td>
                  <td>{c.deltaPoints == null ? "Not comparable" : `${c.deltaPoints > 0 ? "Up" : c.deltaPoints < 0 ? "Down" : "No change"} ${Math.abs(Math.round(c.deltaPoints))} points`}</td>
                </tr>))}</tbody>
            </table>)}
        </div>) : null}
    </section>
  );
}
