import { Router, type Request, type Response } from "express";
import { getActiveProfileContext } from "../lib/profileAccess.js";
import { packagePlan, type PackagePlanId } from "../lib/packagePlans.js";
import { createPackageCheckout, packageAllowance, packageStripe, reconcilePackageCheckout, reconcilePackageSubscription, packageWebhookSecret,configurePackageWebhook,packageBillingReadiness,safePackageBillingError,testPackageCheckouts } from "../services/packageBilling.js";

export const packageBillingRouter = Router();
export const packageBillingAdminRouter = Router();
packageBillingAdminRouter.post("/test-checkout",async(req,res)=>{
  if(req.body?.confirmNoPayment!==true) return res.status(400).json({error:"Confirm the checkout permission test without payment"});
  try {return res.json(await testPackageCheckouts());}
  catch(error) {return res.status(503).json({error:safePackageBillingError(error)});}
});
packageBillingAdminRouter.get("/readiness",async(_req,res)=>{
  res.setHeader("Cache-Control","no-store");
  try {return res.json(await packageBillingReadiness());}
  catch(error) {return res.status(503).json({error:safePackageBillingError(error)});}
});
packageBillingAdminRouter.post("/setup",async(req,res)=>{
  if(req.body?.confirm!==true) return res.status(400).json({error:"Confirm VYVA package billing setup"});
  try {return res.json(await configurePackageWebhook());}
  catch(error) {return res.status(503).json({error:safePackageBillingError(error)});}
});
async function profileFor(req: Request) {
  if (!req.user?.id) throw new Error("Sign in to your VYVA account");
  const context = await getActiveProfileContext(req.user.id);
  if (!context.profileId || context.needsProfileSetup || context.needsProfileSelection) throw new Error("Set up and select your VYVA profile before subscribing");
  if (!["elder", "family"].includes(context.role || "")) throw new Error("Only the profile owner or family member can subscribe");
  return context.profileId;
}
packageBillingRouter.post("/checkout", async (req,res) => {
  if (!req.user?.id) return res.status(401).json({error:"Sign in to your VYVA account"});
  if (!packagePlan(req.body?.plan_id)) return res.status(400).json({error:"Unknown package"});
  try { return res.json({url:await createPackageCheckout(req.user.id,await profileFor(req),req.body.plan_id as PackagePlanId)}); }
  catch(error) { return res.status(409).json({error:error instanceof Error ? error.message : "Could not start checkout"}); }
});
packageBillingRouter.post("/confirm", async (req,res) => {
  if (!req.user?.id) return res.status(401).json({error:"Sign in to your VYVA account"});
  if (typeof req.body?.session_id !== "string" || !/^cs_live_[a-zA-Z0-9]+$/.test(req.body.session_id)) return res.status(400).json({error:"Invalid checkout session"});
  try { return res.json({active:await reconcilePackageCheckout(req.user.id,req.body.session_id)}); }
  catch { return res.status(409).json({error:"Checkout could not be verified for this account"}); }
});
packageBillingRouter.get("/allowance", async (req,res) => {
  if (!req.user?.id) return res.status(401).json({error:"Sign in to your VYVA account"});
  try { return res.json({allowance:await packageAllowance(await profileFor(req))}); }
  catch { return res.status(403).json({error:"Select a profile you own"}); }
});

export async function packageBillingWebhook(req: Request,res: Response) {
  let secret:string|null;
  try {secret=await packageWebhookSecret();} catch {return res.status(503).json({error:"Webhook verification is unavailable"});}
  if (!secret) return res.status(503).json({error:"Webhook verification is not configured"});
  const stripe = packageStripe();
  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body,String(req.headers["stripe-signature"] || ""),secret);
    if (!event.livemode || event.account) throw new Error("Unexpected Stripe event source");
  } catch { return res.status(400).json({error:"Invalid Stripe signature or event source"}); }
  try {
    const object = event.data.object;
    let subscriptionId: string | null = null;
    if (object.object === "subscription" && ["customer.subscription.created","customer.subscription.updated","customer.subscription.deleted"].includes(event.type)) subscriptionId = object.id;
    if (object.object === "checkout.session" && ["checkout.session.completed","checkout.session.async_payment_succeeded"].includes(event.type)) subscriptionId = typeof object.subscription === "string" ? object.subscription : object.subscription?.id ?? null;
    if (object.object === "invoice" && ["invoice.paid","invoice.payment_failed"].includes(event.type)) {
      const sub = object.parent?.subscription_details?.subscription;
      subscriptionId = typeof sub === "string" ? sub : sub?.id ?? null;
    }
    if (subscriptionId) await reconcilePackageSubscription(subscriptionId,stripe);
    return res.json({received:true});
  } catch(error) { console.error("[package-billing] reconciliation failed",error instanceof Error ? error.message : "unknown"); return res.status(500).json({error:"Retry package reconciliation"}); }
}
