import { useState } from "react";
import { getToken } from "@/lib/auth";

type Report = {
  consent: boolean;
  model: string;
  project: boolean;
  extraction: boolean;
  memory: boolean;
  writer: boolean;
};
function Row({
  name,
  ok,
  detail,
}: {
  name: string;
  ok: boolean | null;
  detail: string;
}) {
  return (
    <li className="flex flex-wrap justify-between gap-2 py-2">
      <strong>{name}</strong>
      <span
        className={
          ok === null
            ? "text-amber-800"
            : ok
              ? "text-emerald-800"
              : "text-red-800"
        }
      >
        {ok === null ? "Review" : ok ? "Pass" : "Failed"} · {detail}
      </span>
    </li>
  );
}
export default function CheckinDiagnostic() {
  const [report, setReport] = useState<Report>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  async function run() {
    setBusy(true);
    setError(false);
    setReport(undefined);
    try {
      const token = getToken();
      if (!token) throw Error();
      const response = await fetch("/api/admin/voice/checkin-diagnostic", {
        method: "POST",
        headers: { Authorization: "Bearer " + token },
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) throw Error();
      setReport(await response.json());
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  const model = report?.model;
  return (
    <section className="rounded-2xl border bg-white p-5 text-sm text-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Check-in memory</h2>
        <button
          type="button"
          disabled={busy}
          onClick={run}
          className="rounded-lg bg-violet-700 px-4 py-2 font-semibold text-white disabled:opacity-60"
        >
          {busy ? "Checking…" : "Run memory check"}
        </button>
      </div>
      <p className="mt-2">
        Checks model metadata and the Mem0 project. Uses made-up text for
        extraction. No calls, paid generation or memory writes.
      </p>
      <div aria-live="polite">
        {error && (
          <p role="alert">
            Check unavailable. Verify your admin session and try again.
          </p>
        )}
        {report && (
          <ul className="mt-3 divide-y">
            <Row
              name="Memory and writer"
              ok={report.memory && report.writer ? true : null}
              detail={`Memory ${report.memory ? "on" : "off"} · Writer ${report.writer ? "on" : "off"}`}
            />
            <Row
              name="OpenAI"
              ok={
                model === "visible" ? true : model === "rejected" ? false : null
              }
              detail={
                model === "visible"
                  ? "Key accepted for GPT-4.1 mini metadata"
                  : model === "rejected"
                    ? "Authentication rejected"
                    : model === "restricted"
                      ? "Model metadata access restricted"
                      : model === "unconfigured"
                        ? "Check flags, region and key"
                        : "Could not verify access"
              }
            />
            <Row
              name="Mem0"
              ok={report.project}
              detail={
                report.project
                  ? "Project and database binding match"
                  : "Project or binding unverified"
              }
            />
            <Row
              name="Consent gate"
              ok={report.consent}
              detail="Both opt-ins required in synthetic checks"
            />
            <Row
              name="Synthetic extraction"
              ok={report.extraction}
              detail="Redaction and fact filtering with a simulated reply"
            />
          </ul>
        )}
      </div>
      <p className="mt-2 text-slate-600">
        The writer requires memory and AI consent. This check does not inspect
        individual permissions or verify live generation.
      </p>
    </section>
  );
}
