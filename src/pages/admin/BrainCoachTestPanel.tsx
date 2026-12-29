import { useState } from "react";
import { postJson } from "@/lib/brainCoachDashboardApi";
import AdminPageHeader from "./AdminPageHeader";

type Result = { title: string; expected: string; message: string | null; status: "Pass" | "Fail" | "Review" | "Unavailable" };
const tones = {
  Pass: "bg-emerald-50 text-emerald-800", Fail: "bg-red-50 text-red-800",
  Review: "bg-amber-50 text-amber-900", Unavailable: "bg-stone-100 text-stone-700",
};

export default function BrainCoachTestPanel() {
  const [results, setResults] = useState<Result[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run() {
    setBusy(true);
    setResults([]);
    setError("");
    try {
      setResults(await postJson<Result[]>("/comparison", {}));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not run the comparison.");
    } finally { setBusy(false); }
  }
  return <main className="min-h-screen bg-[#f7f2eb] p-5 text-[#2f2135]">
    <div className="mx-auto max-w-5xl">
      <AdminPageHeader title="Brain Coach test" subtitle="Check the published coach’s text replies using synthetic data." showAdminHome />
      <section className="mt-5 rounded-xl border border-stone-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div><h2 className="text-lg font-semibold">Memory support</h2>
            <p className="mt-1 text-sm text-stone-600">Remember Later · 2/3 &nbsp; · &nbsp; Word Recall · 50/100 · Upcoming Dual session</p>
          </div>
          <button type="button" disabled={busy} onClick={run} className="rounded-lg bg-violet-700 px-5 py-3 text-sm font-semibold text-white hover:bg-violet-800 disabled:opacity-60">
            {busy ? "Checking replies…" : results.length ? "Run again" : "Run comparison"}
          </button>
        </div>
        <p className="mt-4 text-sm text-stone-600">No member records, calls or WhatsApp messages.</p>
        {error && <p role="alert" className="mt-4 text-red-800">{error}</p>}
        <div aria-live="polite">
          {results.map(row => <article key={row.title} className="mt-5 border-t border-stone-200 pt-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-semibold">{row.title}</h3>
              <span className={"rounded-full px-3 py-1 text-sm font-medium " + tones[row.status]}>{row.status}</span>
            </div>
            <p className="my-2 text-sm text-stone-600">Expected {row.expected}</p>
            <blockquote className="whitespace-pre-wrap break-words rounded-lg bg-stone-50 p-4">{row.message ?? "No reply received. Try again."}</blockquote>
          </article>)}
        </div>
        {!!results.length && <p className="mt-5 text-xs text-stone-600">Pass checks the programme name, score or key Dual session details. Check the exact wording below each result. Review means the wording needs a human check.</p>}
      </section>
    </div>
  </main>;
}
