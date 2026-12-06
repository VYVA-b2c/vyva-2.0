import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { apiFetch } from "@/lib/queryClient";

const plans = { essential: ["Essential",60,"24.99"], plus: ["Plus",150,"44.99"], premium: ["Premium",300,"79.99"] } as const;
export default function PackageCheckout() {
  const { plan: key = "" } = useParams();
  const [params] = useSearchParams();
  const plan = Object.prototype.hasOwnProperty.call(plans,key) ? plans[key as keyof typeof plans] : null;
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState("");
  const [active,setActive] = useState(false);
  const sessionId = params.get("session_id");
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
  async function checkout() {
    setBusy(true);setMessage("");
    try {
      const r=await apiFetch("/api/billing/packages/checkout",{method:"POST",body:JSON.stringify({plan_id:key})});
      const data=await r.json();if (!r.ok) throw new Error(data.error);
      const url=new URL(data.url);if (url.hostname!=="checkout.stripe.com") throw new Error("Invalid checkout destination");
      window.location.assign(url.href);
    } catch(error) {setMessage(error instanceof Error ? error.message : "Could not start checkout");setBusy(false);}
  }
  return <main className="mx-auto max-w-lg space-y-6 p-8">
    <h1 className="text-3xl font-semibold">{plan ? `VYVA ${plan[0]}` : "Plan not found"}</h1>
    {plan && <p>{plan[1]} minutes per month · €{plan[2]}/month</p>}
    <p>Subscribe for your selected VYVA profile. Check your profile before continuing. Monthly billing starts only after you complete payment in Stripe.</p>
    <Link className="underline" to="/settings">Check my VYVA profile</Link>
    {message && <p role="status">{message}</p>}
    {plan && !sessionId && !active && <button className="block rounded-full bg-purple-700 px-6 py-3 text-white disabled:opacity-50" disabled={busy} onClick={checkout}>{busy ? "Opening secure checkout…" : `Continue with ${plan[0]}`}</button>}
    <Link className="block underline" to="/settings/subscription">View my subscription</Link>
  </main>;
}
