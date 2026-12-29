import { bindPaid, paidProfile, paidRevision } from "../lib/medPaid.mjs";
import { medPlan, store } from "../lib/medReminder.mjs";

// The parent app holds the session and revision. The embedded wizard can
// suggest times but cannot supply a recipient or grant itself a subscription.
export async function handleAccountMed(req,res,{pool,key,enabled,forPhone,eligible,send}) {
  res.set("Cache-Control","private, no-store");
  if (process.env.ACCOUNT_ACTIVITIES_ENABLED!=="true") return res.sendStatus(404);
  if (!req.user?.id || !req.user.authProvider) return res.sendStatus(401);
  const profile=req.get("X-VYVA-Profile");
  if (!profile || profile.length>128) return res.sendStatus(400);
  try {
    const owner=await paidProfile(pool,req.user.id,profile);
    if (!owner) return res.sendStatus(403);
    // A current subscription can edit locally without any delivery capability.
    if (!enabled(owner.phone) || !owner.phone || !key()) {
      if (req.method==="GET") return res.json({deliveryEnabled:false,needsPhone:!owner.phone});
      return res.sendStatus(503);
    }
    const revision=paidRevision(key(),owner);
    if (req.method==="GET") return res.json({deliveryEnabled:true,revision,lastFour:owner.phone.slice(-4)});
    if (!req.is("application/json") || req.body?.revision!==revision) return res.sendStatus(409);
    const body={...req.body};
    delete body.revision;
    if (Object.hasOwn(body,"phone")) return res.sendStatus(400);
    const plan=medPlan({...body,phone:owner.phone},Date.now(),true);
    if (!plan) return res.sendStatus(400);
    const paid=bindPaid(key(),owner,plan);
    const c=forPhone(owner.phone);
    if (!c || !await eligible(c,owner.phone,paid,true)) return res.sendStatus(409);
    if (!enabled(owner.phone)) return res.sendStatus(503);
    if (!await store.request(pool,c.key,c.route,owner.phone,paid,body=>send(c,body)))
      return res.sendStatus(429);
    return res.status(202).json({status:"pending"});
  } catch { return res.sendStatus(503); }
}
