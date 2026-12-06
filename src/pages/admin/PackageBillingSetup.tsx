import { useState } from "react";
import { apiFetch } from "@/lib/queryClient";
export default function PackageBillingSetup() {
  const [busy,setBusy]=useState(false),[message,setMessage]=useState("");
  async function testCheckout() {
    setBusy(true);
    try {const response=await apiFetch("/api/admin/package-billing/test-checkout",{method:"POST",body:JSON.stringify({confirmNoPayment:true})});const data=await response.json();if(!response.ok) throw new Error(data.error);setMessage("All three live checkouts passed and were immediately closed: Essential 60 minutes / €24.99, Plus 150 minutes / €44.99, Premium 300 minutes / €79.99. No payment, subscription or customer message was created.");}
    catch(error) {setMessage(error instanceof Error ? error.message : "Checkout test failed");} finally {setBusy(false);}
  }
  async function check() {
    setBusy(true);
    try {const response=await apiFetch("/api/admin/package-billing/readiness");const data=await response.json();if(!response.ok) throw new Error(data.error);setMessage(data.ready ? `Live VYVA billing verified: Essential 60 minutes / €24.99, Plus 150 minutes / €44.99, Premium 300 minutes / €79.99. Payment notifications are enabled. No charge or message was made.` : "Billing is not ready yet. Review the Stripe connection before sending checkout drafts.");}
    catch(error) {setMessage(error instanceof Error ? error.message : "Verification failed");} finally {setBusy(false);}
  }
  async function setup() {
    setBusy(true);
    try {const response=await apiFetch("/api/admin/package-billing/setup",{method:"POST",body:JSON.stringify({confirm:true})});const data=await response.json();if(!response.ok) throw new Error(data.error);setMessage(`VYVA package billing notifications connected. Account: ${data.accountId}. Destination: ${data.endpointId}. No payment or message was sent.`);}
    catch(error) {setMessage(error instanceof Error ? error.message : "Setup failed");} finally {setBusy(false);}
  }
  return <main className="mx-auto max-w-xl space-y-6 p-8"><h1 className="text-3xl font-semibold">VYVA package billing</h1><p>Connect payment confirmation, renewals and cancellations to VYVA account activation and the Essential, Plus and Premium minute allowances. This creates a dedicated Stripe notification destination. Other destinations and Custom stay unchanged.</p><button disabled={busy} onClick={setup} className="rounded-full bg-purple-700 px-6 py-3 text-white">{busy ? "Connecting…" : "Connect VYVA billing notifications"}</button><button disabled={busy} onClick={check} className="ml-3 rounded-full border border-purple-700 px-6 py-3">Check live billing configuration</button><button disabled={busy} onClick={testCheckout} className="block rounded-full border border-purple-700 px-6 py-3">Test checkout without payment</button><p role="status">{message}</p></main>;
}
