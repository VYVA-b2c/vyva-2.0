import { useCallback, useEffect, useState } from "react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ApiError, getJson, postJson } from "@/lib/brainCoachDashboardApi";
import { clock } from "./format";

interface Detail {
  id: string; label: string; synthetic: boolean; mode: string; language: string; startedAt: string; completedAt: string | null; abandoned: boolean;
  scoreText: string; generatedAt: string;
  steps: { stepIndex: number; activity: string; level: number; contentVersion: string | null; scoreText: string;
    details: { id: string; key: string; status: string; points: number; maxPoints: number; hintUsed: boolean; attemptKind: string; version: number }[];
    trend: { status: string; note: string; points: { at: string; pct: number }[] } }[];
  events: { seq: number; type: string; at: string }[];
}
const STATUS: Record<string, string> = { confirmed: "Confirmed", pending_review: "Awaiting review", skipped: "Skipped", technical_failure: "Technical failure" };

function newId() { return `r-${crypto.randomUUID().replace(/-/g, "").slice(0, 24)}`; }

export function SessionSheet({ id, onClose, onChanged }: { id: string | null; onClose: () => void; onChanged: () => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!id) return;
    try { setD(await getJson<Detail>(`/sessions/${id}`)); setErr(null); } catch (e) { setErr(e instanceof ApiError && e.status === 404 ? "This session is not available." : "Could not load the session."); }
  }, [id]);
  useEffect(() => { setD(null); setErr(null); void load(); }, [load]);

  async function resolve(detailId: string, points: number) {
    setBusy(detailId);
    try { await postJson(`/details/${detailId}/resolve`, { resolution_id: newId(), points }); await load(); onChanged(); }
    catch { setErr("The review could not be saved. Nothing was changed."); }
    finally { setBusy(null); }
  }
  return (
    <Sheet open={!!id} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>Session {d?.label ?? ""}</SheetTitle>
          <SheetDescription>Pseudonymous detail. No transcripts, recordings or answer keys are shown.</SheetDescription>
        </SheetHeader>
        {err ? <p role="alert" className="mt-3 rounded border border-red-200 bg-red-50 p-2 text-sm text-red-800">{err}</p> : null}
        {!d && !err ? <p className="mt-3 text-sm">Loading…</p> : null}
        {d ? (
          <div className="mt-3 space-y-4 text-sm">
            {d.synthetic ? <p className="rounded bg-fuchsia-100 px-2 py-1 font-semibold text-fuchsia-900">Synthetic demonstration session</p> : null}
            <p><strong>{d.scoreText}</strong></p>
            <p className="text-[#7d6b65]">{d.mode} · {d.language} · started {clock(d.startedAt)} · {d.completedAt ? "completed" : d.abandoned ? "ended early" : "not finished"}</p>
            {d.steps.map((s) => (
              <section key={s.stepIndex} aria-label={`${s.activity}, step ${s.stepIndex + 1}`} className="rounded-lg border border-[#eadfd5] p-3">
                <h3 className="font-semibold">{s.activity} · level {s.level}</h3>
                <p>{s.scoreText}</p>
                <ul className="mt-1 space-y-1">
                  {s.details.map((x) => (
                    <li key={x.id} className="flex flex-wrap items-center justify-between gap-2">
                      <span>{STATUS[x.status]}{x.status === "confirmed" ? ` · ${x.points} of ${x.maxPoints}` : ""}{x.hintUsed ? " · hint used" : ""}{x.attemptKind !== "independent_first" ? ` · ${x.attemptKind.replace("_", " ")}` : ""}</span>
                      {x.status === "pending_review" ? (
                        <span className="flex gap-2">
                          <button type="button" disabled={busy === x.id} onClick={() => resolve(x.id, x.maxPoints)} className="rounded border border-purple-300 px-2 py-1 text-xs font-semibold text-purple-900 disabled:opacity-50">Confirm point</button>
                          <button type="button" disabled={busy === x.id} onClick={() => resolve(x.id, 0)} className="rounded border border-slate-300 px-2 py-1 text-xs font-semibold disabled:opacity-50">Confirm no point</button>
                        </span>) : null}
                    </li>))}
                </ul>
                <p className="mt-2 text-xs text-[#7d6b65]">{s.trend.note}</p>
              </section>))}
            <section aria-label="Session timeline">
              <h3 className="font-semibold">Timeline</h3>
              <ol className="mt-1 space-y-0.5 text-xs">{d.events.map((e) => <li key={e.seq}>{clock(e.at)} · {e.type.replace(/_/g, " ")}</li>)}</ol>
            </section>
          </div>) : null}
      </SheetContent>
    </Sheet>
  );
}
