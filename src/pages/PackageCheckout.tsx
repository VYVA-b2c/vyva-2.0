import { useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { apiFetch } from "@/lib/queryClient";
import { openPackageCheckout } from "@/lib/packageCheckoutNavigation";

const plans = { essential: ["Essential",60,"24.99"], plus: ["Plus",150,"44.99"], premium: ["Premium",300,"79.99"] } as const;
export default function PackageCheckout() {
  const { plan: key = "" } = useParams();
  const [params] = useSearchParams();
  const plan = Object.prototype.hasOwnProperty.call(plans,key) ? plans[key as keyof typeof plans] : null;
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState("");
  const [active,setActive] = useState(false);
  const sessionId = params.get("session_id");
  const cancelledCheckout = params.get("cancelled") === "1";
  const attempt = useRef<{key:string;promise:Promise<string>} | null>(null);
  const [retry,setRetry] = useState(0);
  useEffect(() => {
    if (!plan || sessionId || cancelledCheckout) return;
    let disposed = false;
    setBusy(true);setMessage("");
    const attemptKey = `${key}:${retry}`;
    // Reuse the request during StrictMode's effect replay. The server also
    // reuses an existing open checkout bound to this account and profile.
    if (attempt.current?.key !== attemptKey) {
      attempt.current = {key:attemptKey,promise:(async()=>{
        const response=await apiFetch("/api/billing/packages/checkout",{method:"POST",body:JSON.stringify({plan_id:key})});
        const data=await response.json();
        if(!response.ok) throw new Error(data.error || "Could not open checkout");
        return data.url as string;
      })()};
    }
    attempt.current.promise.then(url=>{if(!disposed) openPackageCheckout(url);})
      .catch(error=>{if(!disposed){setMessage(error instanceof Error ? error.message : "Could not open checkout");setBusy(false);}});
    return ()=>{disposed=true;};
  },[key,plan,sessionId,cancelledCheckout,retry]);
  useEffect(() => {
    if (!sessionId) return;
    let cancelled = false;
    setBusy(true);
    apiFetch("/api/billing/packages/confirm",{method:"POST",body:JSON.stringify({session_id:sessionId})})
      .then(async r => { const data=await r.json(); if (!r.ok) throw new Error(data.error); return data; })
      .then(data => { if (!cancelled) {setActive(data.active); setMessage(data.active ? "Your subscription and monthly minutes are active." : "Payment confirmation is pending. Refresh this page to check again.");} })
      .catch(() => { if (!cancelled) setMessage("We could not confirm this payment yet. Please contact Team VYVA before paying again."); })
      .finally(() => { if (!cancelled) setBusy(false); });
    return () => {cancelled=true;};
  },[sessionId]);
  return <main className="mx-auto max-w-lg space-y-6 p-8">
    <h1 className="text-3xl font-semibold">{plan ? `VYVA ${plan[0]}` : "Plan not found"}</h1>
    {plan && <p>{plan[1]} minutes per month · €{plan[2]}/month</p>}
    <p>{cancelledCheckout ? "Checkout cancelled. No new checkout will open automatically." : "Opening secure Stripe checkout for your selected VYVA profile. Billing starts only when you complete payment in Stripe."}</p>
    <Link className="underline" to="/settings">Check my VYVA profile</Link>
    {message && <p role="status">{message}</p>}
    {busy && !sessionId && <p role="status">Opening secure checkout…</p>}
    {plan && !sessionId && !active && !busy && (message || cancelledCheckout) && <button className="block rounded-full bg-purple-700 px-6 py-3 text-white" onClick={()=>{
      if(cancelledCheckout) window.location.assign(`/subscribe/${key}`);
      else setRetry(value=>value+1);
    }}>Try checkout again</button>}
    <Link className="block underline" to="/settings/subscription">View my subscription</Link>
  </main>;
}
