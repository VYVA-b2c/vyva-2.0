import crypto from "node:crypto";
import Stripe from "stripe";
import { pool } from "../db.js";
import { PACKAGE_PLANS, packageFromPrice, packagePlan, type PackagePlanId } from "../lib/packagePlans.js";

export const PACKAGE_STRIPE_ACCOUNT = "acct_1Pco49IaJLWzMSyC";
const WEBHOOK_URL = "https://v2.vyva.life/api/billing/packages/webhook";
const WEBHOOK_EVENTS: Stripe.WebhookEndpointCreateParams.EnabledEvent[] = ["checkout.session.completed","checkout.session.async_payment_succeeded","invoice.paid","invoice.payment_failed","customer.subscription.created","customer.subscription.updated","customer.subscription.deleted"];
export async function packageBillingReadiness(stripe=packageStripe()) {
  await assertMerchant(stripe);
  const prices=await Promise.all(Object.entries(PACKAGE_PLANS).map(async([id,plan])=>{
    const price=await stripe.prices.retrieve(plan.priceId);
    return {plan:id,minutes:plan.minutes,eur:plan.cents/100,ready:price.active && price.livemode && price.currency==="eur" && price.unit_amount===plan.cents && price.recurring?.interval==="month" && price.recurring.interval_count===1};
  }));
  const {rows}=await pool.query("select endpoint_id from vyva_package_webhook_config where id='vyva_packages'");
  const endpoint=rows[0] ? await stripe.webhookEndpoints.retrieve(rows[0].endpoint_id) : null;
  const notificationsReady=!!endpoint && endpoint.url===WEBHOOK_URL && endpoint.status==="enabled" && WEBHOOK_EVENTS.every(e=>endpoint.enabled_events.includes(e)) && !!await packageWebhookSecret();
  return {accountId:PACKAGE_STRIPE_ACCOUNT,prices,notificationsReady,ready:prices.every(p=>p.ready) && notificationsReady};
}
// Permission smoke test: no contact/customer is supplied, no URL is exposed,
// and each newly created checkout is immediately expired. Never creates or pays
// an invoice, creates a subscription, or sends a customer message.
export async function testPackageCheckouts(stripe=packageStripe()) {
  if(!(await packageBillingReadiness(stripe)).ready) throw new Error("Connect billing notifications before testing checkout");
  const results=[];
  for(const [id,plan] of Object.entries(PACKAGE_PLANS)) {
    let session:Stripe.Checkout.Session|undefined;
    let checkoutExpired=false;
    try {
      session=await stripe.checkout.sessions.create({mode:"subscription",line_items:[{price:plan.priceId,quantity:1}],metadata:{vyva_permission_check:"no_payment_no_messages"},success_url:`${origin()}/subscribe/${id}`,cancel_url:`${origin()}/subscribe/${id}`,expires_at:Math.floor(Date.now()/1000)+1800},{idempotencyKey:`vyva-package-check-${crypto.randomUUID()}`});
      if(!session.livemode || session.currency!=="eur" || session.amount_total!==plan.cents || session.subscription || session.status!=="open") throw new Error("Unexpected checkout test result");
    } finally {
      if(session?.id) {
        const expired=await stripe.checkout.sessions.expire(session.id);
        checkoutExpired=expired.status==="expired";
      }
    }
    if(!checkoutExpired) throw new Error("The test checkout could not be closed");
    results.push({plan:id,minutes:plan.minutes,eur:plan.cents/100,checkoutExpired:true});
  }
  return {passed:true,results,chargesMade:0,messagesSent:0};
}
function webhookKey() {
  const key=process.env.STRIPE_PACKAGE_SECRET_KEY || process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("Stripe is not configured");
  return crypto.createHash("sha256").update(`vyva-package-webhook-v1:${key.trim()}`).digest();
}
function sealSecret(secret:string) {
  const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv("aes-256-gcm",webhookKey(),iv);
  cipher.setAAD(Buffer.from(WEBHOOK_URL));
  const body=Buffer.concat([cipher.update(secret,"utf8"),cipher.final()]);
  return [iv,cipher.getAuthTag(),body].map(b=>b.toString("base64")).join(".");
}
function openSecret(value:string) {
  const [iv,tag,body]=value.split(".").map(s=>Buffer.from(s,"base64"));
  const cipher=crypto.createDecipheriv("aes-256-gcm",webhookKey(),iv);cipher.setAAD(Buffer.from(WEBHOOK_URL));cipher.setAuthTag(tag);
  return Buffer.concat([cipher.update(body),cipher.final()]).toString("utf8");
}
export async function packageWebhookSecret() {
  if(process.env.STRIPE_PACKAGE_WEBHOOK_SECRET) return process.env.STRIPE_PACKAGE_WEBHOOK_SECRET;
  const {rows}=await pool.query("select encrypted_secret from vyva_package_webhook_config where id='vyva_packages'");
  return rows[0] ? openSecret(rows[0].encrypted_secret) : null;
}
// Dedicated endpoint only: never edits any existing Stripe destination. The signing
// secret stays encrypted in a server-only table and is never returned to the UI.
export async function configurePackageWebhook(stripe=packageStripe()) {
  await assertMerchant(stripe);
  const cx=await pool.connect();
  try {
    await cx.query("begin");await cx.query("select pg_advisory_xact_lock(hashtext('vyva-package-webhook-setup'))");
    const {rows}=await cx.query("select endpoint_id,encrypted_secret from vyva_package_webhook_config where id='vyva_packages'");
    if(rows[0]) {
      openSecret(rows[0].encrypted_secret);
      const endpoint=await stripe.webhookEndpoints.retrieve(rows[0].endpoint_id);
      if(endpoint.url!==WEBHOOK_URL || endpoint.status!=="enabled" || !WEBHOOK_EVENTS.every(e=>endpoint.enabled_events.includes(e))) throw new Error("Dedicated VYVA webhook needs review");
      await cx.query("commit");return {configured:true,endpointId:endpoint.id,accountId:PACKAGE_STRIPE_ACCOUNT};
    }
    const endpoint=await stripe.webhookEndpoints.create({url:WEBHOOK_URL,api_version:Stripe.API_VERSION,enabled_events:WEBHOOK_EVENTS,description:"VYVA account package activation and minute allowances"},{idempotencyKey:"vyva-packages-webhook-v1"});
    if(!endpoint.secret) throw new Error("Stripe did not return webhook verification credentials");
    await cx.query("insert into vyva_package_webhook_config(id,endpoint_id,encrypted_secret) values('vyva_packages',$1,$2)",[endpoint.id,sealSecret(endpoint.secret)]);
    await cx.query("commit");return {configured:true,endpointId:endpoint.id,accountId:PACKAGE_STRIPE_ACCOUNT};
  } catch(error) {await cx.query("rollback");throw error;} finally {cx.release();}
}
export function packageStripe() {
  const key=process.env.STRIPE_PACKAGE_SECRET_KEY || process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("Stripe is not configured");
  return new Stripe(key.trim());
}
export function safePackageBillingError(error:unknown) {
  const e=error as {message?:string;type?:string;code?:string};
  if(e.message==="VYVA Stripe account mismatch") return "The configured Stripe key belongs to a different merchant. Save VYVA's live key as STRIPE_PACKAGE_SECRET_KEY in Vercel; existing keys stay unchanged.";
  if(e.message==="Stripe is not configured" || e.type==="StripeAuthenticationError") return "Stripe rejected or could not find the API key. Save VYVA's live key as STRIPE_PACKAGE_SECRET_KEY in Vercel; existing keys stay unchanged.";
  if(e.type==="StripePermissionError") return "The Stripe key lacks permission for VYVA account, price or webhook configuration. Use a VYVA key with those permissions.";
  if(e.code==="42P01") return "The package billing database migration is missing.";
  if(e.code==="42501") return "The server database role cannot access the package billing tables.";
  if(e.type==="StripeInvalidRequestError") return "Stripe rejected the billing configuration request. Review the dedicated endpoint and Stripe API permissions.";
  return "VYVA billing configuration could not be verified. No other Stripe destinations were modified.";
}
async function assertMerchant(stripe: Stripe) {
  const account = await stripe.accounts.retrieve(null);
  if (account.id !== PACKAGE_STRIPE_ACCOUNT) throw new Error("VYVA Stripe account mismatch");
}
function origin() {
  return "https://v2.vyva.life";
}

// Persist the signed-in account/profile binding before creating a provider session.
// No account is ever matched by an email supplied to Stripe or by a public link parameter.
export async function createPackageCheckout(accountId: string, profileId: string, planId: PackagePlanId, stripe = packageStripe()) {
  const plan = packagePlan(planId);
  if (!plan) throw new Error("Unknown package");
  if (!await packageWebhookSecret()) throw new Error("Payment notifications must be connected before checkout");
  await assertMerchant(stripe);
  const price = await stripe.prices.retrieve(plan.priceId);
  if (!price.active || !price.livemode || price.currency !== "eur" || price.unit_amount !== plan.cents || price.recurring?.interval !== "month" || price.recurring.interval_count !== 1) throw new Error("Stripe package price mismatch");
  const cx = await pool.connect();
  try {
    await cx.query("begin");
    await cx.query("select pg_advisory_xact_lock(hashtext($1))", [`package-checkout:${profileId}`]);
    const { rows: profiles } = await cx.query("select id,full_name,stripe_customer_id,stripe_subscription_id from profiles where id=$1 for update", [profileId]);
    if (!profiles[0]) throw new Error("Profile not found");
    // Managing/changing an existing paid subscription belongs in the billing portal.
    if (profiles[0].stripe_subscription_id) throw new Error("Use billing management for your existing subscription");
    const { rows: existing } = await cx.query("select * from vyva_package_checkouts where profile_id=$1 and expires_at>now() and status='pending' order by created_at desc limit 1", [profileId]);
    if (existing[0]) {
      if (existing[0].account_id !== accountId) throw new Error("A checkout is already open for this profile; complete it or wait for it to expire");
      const session = await stripe.checkout.sessions.retrieve(existing[0].session_id);
      if (!session.livemode || session.mode !== "subscription" || session.client_reference_id !== existing[0].id) throw new Error("Checkout account binding mismatch");
      if (session.status === "open") {
        if (session.payment_status === "paid" || session.subscription) throw new Error("Your checkout payment is being processed");
        if (existing[0].plan_id === planId && session.url) { await cx.query("commit"); return session.url; }
        // Switching packages closes only this account's unpaid session before
        // opening the new one. Stripe's atomic expiration prevents paying both.
        const expired = await stripe.checkout.sessions.expire(session.id);
        if (expired.status !== "expired") throw new Error("Could not close the previous unpaid checkout; please try again");
      }
      if (session.status === "complete") throw new Error("Your completed checkout is being processed");
      await cx.query("update vyva_package_checkouts set status='expired' where id=$1", [existing[0].id]);
    }
    const id = crypto.randomUUID();
    const expires = Math.floor(Date.now()/1000) + 1800;
    await cx.query("insert into vyva_package_checkouts(id,account_id,profile_id,plan_id,expires_at) values($1,$2,$3,$4,to_timestamp($5))", [id,accountId,profileId,planId,expires]);
    const session = await stripe.checkout.sessions.create({
      mode: "subscription", client_reference_id: id,
      ...(profiles[0].stripe_customer_id ? {customer:profiles[0].stripe_customer_id} : {}),
      line_items: [{ price: plan.priceId, quantity: 1 }],
      metadata: { vyva_package_checkout: id },
      subscription_data: { metadata: { vyva_package_checkout: id } },
      success_url: `${origin()}/subscribe/${planId}?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin()}/subscribe/${planId}?cancelled=1`,
      expires_at: expires,
    }, { idempotencyKey: `vyva-package-${id}` });
    if (!session.url || !session.livemode) throw new Error("Expected a live VYVA checkout session");
    await cx.query("update vyva_package_checkouts set session_id=$2 where id=$1", [id,session.id]);
    await cx.query("commit");
    return session.url;
  } catch (error) { await cx.query("rollback"); throw error; }
  finally { cx.release(); }
}

function objectId(value: unknown): string | null {
  return typeof value === "string" ? value : value && typeof value === "object" && "id" in value ? String(value.id) : null;
}

// Always fetch current provider state, so delayed/out-of-order notifications cannot
// revive an old subscription or award minutes on a failed/incomplete checkout.
export async function reconcilePackageSubscription(subscriptionId: string, stripe = packageStripe()) {
  await assertMerchant(stripe);
  const cx = await pool.connect();
  try {
    await cx.query("begin");
    await cx.query("select pg_advisory_xact_lock(hashtext($1))", [`package-sub:${subscriptionId}`]);
    const sub = await stripe.subscriptions.retrieve(subscriptionId, { expand: ["latest_invoice"] });
    if (!sub.livemode) throw new Error("Test subscription cannot activate a live account");
    const intent = sub.metadata.vyva_package_checkout;
    if (!intent) { await cx.query("commit"); return false; } // Custom/legacy/other purchases are untouched.
    const { rows } = await cx.query("select * from vyva_package_checkouts where id=$1 for update", [intent]);
    const checkout = rows[0];
    if (!checkout?.session_id) throw new Error("Package checkout binding is not ready");
    const session = await stripe.checkout.sessions.retrieve(checkout.session_id);
    const customer = objectId(sub.customer);
    if (!session.livemode || session.status !== "complete" || session.mode !== "subscription" || session.client_reference_id !== intent || objectId(session.subscription) !== sub.id || objectId(session.customer) !== customer) throw new Error("Checkout account binding mismatch");
    const item = sub.items.data[0];
    const planId = item && packageFromPrice(item.price.id);
    if (sub.items.data.length !== 1 || !planId || (item.quantity ?? 1) !== 1) throw new Error("Unrecognised package price or quantity");
    const invoice = sub.latest_invoice && typeof sub.latest_invoice !== "string" ? sub.latest_invoice : null;
    const line = invoice?.lines.data.find(l => l.period.start === item.current_period_start && l.period.end === item.current_period_end);
    const paid = sub.status === "active" && session.payment_status === "paid" && invoice?.status === "paid" && !!line && item.current_period_end > Date.now()/1000;
    const { rows: profileRows } = await cx.query("select stripe_subscription_id,stripe_customer_id from profiles where id=$1 for update", [checkout.profile_id]);
    if (!profileRows[0]) throw new Error("Checkout profile no longer exists");
    if (profileRows[0].stripe_subscription_id && profileRows[0].stripe_subscription_id !== sub.id) throw new Error("Profile already has another subscription");
    if (profileRows[0].stripe_customer_id && profileRows[0].stripe_customer_id !== customer) throw new Error("Profile already has another billing customer");
    const {rows: customerProfiles}=await cx.query("select id from profiles where stripe_customer_id=$1 and id<>$2 limit 1",[customer,checkout.profile_id]);
    if(customerProfiles.length) throw new Error("Billing customer belongs to another profile");
    if (paid) {
      // One grant per subscription billing period, shared across every invoice/event retry.
      // Plan changes never stack allowances; the current paid period is updated in place.
      await cx.query(`insert into vyva_package_periods(profile_id,subscription_id,period_start,period_end,plan_id,allowance_minutes,invoice_id)
        values($1,$2,to_timestamp($3),to_timestamp($4),$5,$6,$7)
        on conflict(subscription_id,period_start) do update set period_end=excluded.period_end,plan_id=excluded.plan_id,allowance_minutes=excluded.allowance_minutes,invoice_id=excluded.invoice_id`,
        [checkout.profile_id,sub.id,item.current_period_start,item.current_period_end,planId,PACKAGE_PLANS[planId].minutes,invoice!.id]);
      await cx.query("update profiles set stripe_customer_id=$2,stripe_subscription_id=$3,subscription_tier=$4,subscription_status='active',trial_ends_at=null,updated_at=now() where id=$1", [checkout.profile_id,customer,sub.id,planId]);
      await cx.query("update vyva_package_checkouts set status='paid',subscription_id=$2 where id=$1", [intent,sub.id]);
    } else if (profileRows[0].stripe_subscription_id === sub.id) {
      const status = sub.status === "past_due" || sub.status === "unpaid" ? "past_due" : "cancelled";
      await cx.query("update profiles set subscription_status=$2,subscription_tier='free',updated_at=now() where id=$1", [checkout.profile_id,status]);
    }
    await cx.query("commit"); return paid;
  } catch (error) { await cx.query("rollback"); throw error; }
  finally { cx.release(); }
}

export async function reconcilePackageCheckout(accountId: string, sessionId: string, stripe = packageStripe()) {
  const { rows } = await pool.query("select * from vyva_package_checkouts where session_id=$1 and account_id=$2", [sessionId,accountId]);
  if (!rows[0]) throw new Error("Checkout does not belong to this account");
  const session = await stripe.checkout.sessions.retrieve(sessionId);
  const sub = objectId(session.subscription);
  return sub ? reconcilePackageSubscription(sub,stripe) : false;
}

// Match the checkout record even after cancellation or an expired allowance.
// A tier name alone cannot distinguish legacy Premium from a package.
export async function packagePortalStripe(
  accountId: string,
  profileId: string,
  subscriptionId: string | null,
) {
  if (!subscriptionId) return null;
  const { rows } = await pool.query(
    "select account_id from vyva_package_checkouts where profile_id=$1 and subscription_id=$2 and status='paid' limit 1",
    [profileId, subscriptionId],
  );
  if (!rows.length) return null;
  if (rows[0].account_id !== accountId) throw new Error("Package belongs to another account");
  const stripe = packageStripe();
  await assertMerchant(stripe);
  return stripe;
}

export async function packageAllowance(profileId: string) {
  const { rows } = await pool.query(`select p.plan_id,p.allowance_minutes,p.period_start,p.period_end from vyva_package_periods p
    join profiles u on u.id=p.profile_id and u.stripe_subscription_id=p.subscription_id
    where p.profile_id=$1 and u.subscription_status='active' and u.subscription_tier=p.plan_id and p.period_start<=now() and p.period_end>now()
    order by p.period_start desc limit 1`, [profileId]);
  return rows[0] ?? null;
}
