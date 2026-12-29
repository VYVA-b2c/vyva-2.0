import { useState } from "react";
import { createPortal } from "react-dom";
import { apiFetch } from "@/lib/queryClient";

type Review = { contactRequest?: { receivedAt?: string; contactMethod?: string; dataConsent?: boolean; storedConsentStatus?: string }; recipient: string; name: string; sender: string; senderName: string; templateName: string; language: string; message: string; reviewHash: string; sendReady: boolean; blockers: string[]; messageType?: "template" | "text"; replyWindowExpiresAt?: string | null };
export default function MarketingWhatsappReview({ draftId, onSent }: { draftId: string; onSent?: () => void }) {
  const [open, setOpen] = useState(false);
  const [review, setReview] = useState<Review | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [evidence, setEvidence] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [accepted, setAccepted] = useState(false);
  async function load() {
    setOpen(true); setReview(null); setBusy(true); setError(""); setConfirmed(false); setEvidence("");
    try {
      const response = await apiFetch(`/api/admin/marketing/content/${draftId}/whatsapp-review`);
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Review could not load.");
      setReview(result.review);
    } catch (error) { setError(error instanceof Error ? error.message : "Review could not load."); }
    finally { setBusy(false); }
  }
  async function send() {
    if (!review?.sendReady || !confirmed || evidence.trim().length < 10 || busy || accepted) return;
    setBusy(true); setError("");
    try {
      const response = await apiFetch(`/api/admin/marketing/content/${draftId}/whatsapp-send`, { method: "POST", body: JSON.stringify({ reviewHash: review.reviewHash, confirmSend: true, consentEvidence: evidence }) });
      const result = await response.json();
      if (!response.ok) { setReview(null); throw new Error(result.error || "Sending could not be confirmed."); }
      setAccepted(true);
    } catch (error) { setError(error instanceof Error ? error.message : "Sending could not be confirmed."); }
    finally { setBusy(false); }
  }
  return <>
    <button type="button" className="rounded-xl border border-green-300 px-3 py-2 text-xs font-bold text-green-800" onClick={() => void load()}>Review WhatsApp</button>
    {open && createPortal(<div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4">
      <section role="dialog" aria-modal="true" aria-label="Review WhatsApp message" className="max-h-[90vh] w-full max-w-2xl overflow-auto rounded-2xl bg-white p-6 text-[#241133]">
        <h2 className="text-xl font-bold">Review WhatsApp message</h2>
        <p className="my-2 text-sm">This opens a review only. Sending requires the separate confirmation below.</p>
        {busy && <p role="status">Checking…</p>}
        {error && <p role="alert" className="my-3 text-red-700">{error}</p>}
        {review && <><dl className="my-4 text-sm"><dt>From</dt><dd>{review.senderName} · {review.sender}</dd><dt>To</dt><dd>{review.name} · {review.recipient}</dd><dt>{review.sendReady && review.messageType !== "text" ? "Approved Meta template" : "Source template"}</dt><dd>{review.templateName} · {review.language}</dd></dl>
          {review.messageType === "text" && review.replyWindowExpiresAt && <p className="my-3 text-sm">Reply to a verified incoming message. The reply window closes {new Date(review.replyWindowExpiresAt).toLocaleString()}. It is checked again when you click Send.</p>}
          {review.contactRequest && <div className="my-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm"><p className="font-bold">Website contact request</p><p>Received: {review.contactRequest.receivedAt ? new Date(review.contactRequest.receivedAt).toLocaleString() : "Not recorded"}</p><p>Requested contact method: {review.contactRequest.contactMethod || "Not recorded"}</p><p>Data consent: {review.contactRequest.dataConsent ? "Recorded" : "Not recorded"}. Data consent alone does not establish permission for promotional messages.</p></div>}
          <pre className="whitespace-pre-wrap rounded-xl bg-slate-50 p-4 font-sans text-sm">{review.message}</pre>
          {!review.sendReady && <div role="status" className="my-4 rounded-xl bg-amber-50 p-4 text-sm"><p className="font-bold">Available for review. Sending is blocked.</p><ul className="list-inside list-disc">{review.blockers.map(reason => <li key={reason}>{reason}</li>)}</ul></div>}
          {!accepted && review.sendReady && <><label className="mt-4 block text-sm">Permission to contact this recipient: record the source and date.<textarea value={evidence} onChange={event => setEvidence(event.target.value)} className="mt-1 w-full rounded-lg border p-2" /></label>
          <label className="my-4 flex gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />I have checked the recipient, message and permission, and want to send this one WhatsApp message now.</label>
          <button type="button" disabled={busy || !confirmed || evidence.trim().length < 10} onClick={() => void send()} className="rounded-xl bg-green-700 px-4 py-2 font-bold text-white disabled:opacity-40">Send this WhatsApp message now</button></>}
        </>}
        {accepted && <p role="status" className="my-4 text-green-800">Meta accepted this message. This does not confirm delivery. Further sends from this draft are blocked.</p>}
        <button type="button" className="ml-4 rounded-xl border px-4 py-2" disabled={busy} onClick={() => { setOpen(false); if (accepted) onSent?.(); }}>Close</button>
      </section>
    </div>, document.body)}
  </>;
}
