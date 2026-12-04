import { useState } from "react";
import { postJson } from "@/lib/brainCoachDashboardApi";
import { useToast } from "@/hooks/use-toast";

const btn = "inline-flex min-h-[44px] items-center gap-2 rounded-md border border-purple-300 bg-white px-3 py-2 text-sm font-semibold text-purple-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple-700";

export function SharePanel({ params }: { params: URLSearchParams }) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<string | null>(null);

  async function copy(text: string, what: string) {
    try { await navigator.clipboard.writeText(text); toast({ title: `${what} copied` }); }
    catch { toast({ title: "Could not copy automatically", description: text }); }
  }
  async function snapshot() {
    setBusy(true);
    try {
      const r = await postJson<{ id: string; expiresAt: string }>("/snapshots", { expires_in_days: 14 }, params);
      const url = `${window.location.origin}/admin/brain-coach/snapshots/${r.id}`;
      setLink(url); await copy(url, "Snapshot link");
    } catch { toast({ title: "Snapshot not created", description: "Nothing was shared. Try again." }); }
    finally { setBusy(false); }
  }
  return (
    <div className="flex flex-wrap items-start gap-2">
      <button type="button" className={btn} onClick={() => copy(window.location.href, "Live view link")} title="Opens the current data, with these filters, under the recipient’s own permissions">Copy live view link</button>
      <button type="button" className={btn} disabled={busy} onClick={snapshot} title="Creates a dated, read-only aggregate report for signed-in colleagues. Expires in 14 days.">{busy ? "Creating…" : "Share snapshot"}</button>
      {link ? <p className="basis-full text-xs text-[#4a3b44]" role="status">Snapshot created: dated, read-only, aggregate numbers only, signed-in access, expires in 14 days. <a className="font-semibold text-purple-800 underline" href={link}>Open it</a></p> : null}
    </div>
  );
}
