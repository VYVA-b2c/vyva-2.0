/* eslint-disable @typescript-eslint/no-explicit-any -- renders stored snapshot JSON; the payload shape is built and validated server-side */
import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import AdminPageHeader from "./AdminPageHeader";
import { ApiError, getJson, postJson } from "@/lib/brainCoachDashboardApi";
import { ratioText } from "@/components/brainCoachDashboard/format";
import { dayLabel } from "@/components/brainCoachDashboard/format";

type R = { n: number | string; d: number | string; pct: number | null };
interface Snap { id: string; title: string; createdAt: string; expiresAt: string; payload: any }

const rt = (r: R) => ratioText(r as never);

/** Read-only, dated, aggregate-only. No filters UI, no live rows, no session links. */
export default function BrainCoachSnapshotPage() {
  const { id = "" } = useParams();
  const [s, setS] = useState<Snap | null>(null);
  const [err, setErr] = useState<{ status: number; message: string } | null>(null);
  const [revoked, setRevoked] = useState(false);
  useEffect(() => {
    getJson<Snap>(`/snapshots/${id}`).then(setS).catch((e) => setErr(e instanceof ApiError ? { status: e.status, message: e.message } : { status: 0, message: "Could not load this snapshot." }));
  }, [id]);
  const p = s?.payload;
  return (
    <main className="min-h-screen bg-[#f7f2eb] px-4 py-6 text-[#2f2135] sm:px-6 lg:px-8">
      <div className="mx-auto max-w-4xl space-y-4">
        <AdminPageHeader title={s?.title ?? "Brain Coach voice snapshot"} subtitle="A dated, read-only aggregate report. Numbers here do not change after it was created." />
        {err ? <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{err.status === 410 ? err.message : err.status === 404 ? "This snapshot does not exist, or you do not have access." : err.message}</p> : null}
        {s && p ? (
          <>
            <p className="rounded-lg border border-[#eadfd5] bg-white p-3 text-sm">
              Created {new Date(s.createdAt).toLocaleString()} · Period {dayLabel(p.period.from)} to {dayLabel(new Date(Date.parse(p.period.to) - 1).toISOString())}
              {p.previousPeriod ? ` · compared with the preceding period` : ""} · expires {new Date(s.expiresAt).toLocaleDateString()} · groups smaller than {p.minGroupSize} are hidden.
              {p.includesSynthetic ? " Includes synthetic demonstration data." : ""}
            </p>
            <section aria-labelledby="sh-h" className="rounded-xl border border-[#eadfd5] bg-white p-4">
              <h2 id="sh-h" className="font-serif text-xl">Headline metrics</h2>
              <table className="mt-2 w-full text-left text-sm"><caption className="sr-only">Headline metrics at snapshot time</caption>
                <thead><tr className="text-xs uppercase text-[#7d6b65]"><th scope="col" className="py-1">Metric</th><th scope="col">This period</th><th scope="col">Previous period</th></tr></thead>
                <tbody>{([["Completed sessions", "completedSessions"], ["Independent correct responses", "independentCorrect"], ["Independent points (partial credit kept)", "independentPoints"], ["Hint use", "hintUse"], ["Unresolved responses (awaiting review)", "unresolved"]] as const).map(([l, k]) => (
                  <tr key={k} className="border-t border-[#f3ece5]"><th scope="row" className="py-1 font-semibold">{l}</th><td>{rt(p.headline[k])}</td><td>{p.previous ? rt(p.previous[k]) : "—"}</td></tr>))}
                  <tr className="border-t border-[#f3ece5]"><th scope="row" className="py-1 font-semibold">Skipped / technical failures</th><td>{String(p.headline.skipped)} / {String(p.headline.technicalFailures)}</td><td>{p.previous ? `${String(p.previous.skipped)} / ${String(p.previous.technicalFailures)}` : "—"}</td></tr>
                </tbody></table>
            </section>
            <section aria-labelledby="sp-h" className="rounded-xl border border-[#eadfd5] bg-white p-4">
              <h2 id="sp-h" className="font-serif text-xl">Participation by category</h2>
              <ul className="mt-2 text-sm">{p.participation.map((c: any) => <li key={c.category}>{c.label}: {rt(c.sessionsOfStarted)} of sessions started</li>)}</ul>
            </section>
            <section aria-labelledby="sf-h" className="rounded-xl border border-[#eadfd5] bg-white p-4">
              <h2 id="sf-h" className="font-serif text-xl">Findings at the time</h2>
              {p.findings.length === 0 ? <p className="mt-2 text-sm">None.</p> : <ul className="mt-2 space-y-2 text-sm">{p.findings.map((f: any) => <li key={f.id}><strong>{f.title}</strong>. {f.reason} <span className="text-[#7d6b65]">Next: {f.nextAction}</span></li>)}</ul>}
            </section>
            <button type="button" disabled={revoked} className="rounded border border-red-300 px-3 py-2 text-sm font-semibold text-red-800 disabled:opacity-50"
              onClick={async () => { if (window.confirm("Revoke this snapshot? Anyone with the link will lose access.")) { await postJson(`/snapshots/${id}/revoke`, {}); setRevoked(true); } }}>{revoked ? "Revoked" : "Revoke this snapshot"}</button>
          </>) : null}
      </div>
    </main>
  );
}
