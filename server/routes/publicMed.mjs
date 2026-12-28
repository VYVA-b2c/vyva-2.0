import { pool } from "../db.js";
import { approved, dispatchMed, medPlan, names, purpose, store } from "../lib/medReminder.mjs";
import { confirmSchedule, forPhone, inboundSchedule, key, runSchedule, send, templates } from "./publicBrain.mjs";
import { scheduledContactOptedOut, liveScheduledRelayKey } from "./vyvaHealthScheduledLive.js";

function enabled() {
  const env = process.env;
  return !!key() && env.MED_REMINDERS_ENABLED === "true" && env.B2C_PUBLIC_TRIAL === "true"
    && /^[a-f0-9]{64}$/.test(env.B2C_TRIAL_KEY ?? "") && !!env.CRON_SECRET
    && ["true","1"].includes(env.META_VYVA_HEALTH_SEND_ENABLED);
}
async function eligible(c,phone,p,initial=false) {
  const relay=liveScheduledRelayKey();
  if (!enabled() || !relay || !phone.startsWith(c.route.prefix) ||
      await scheduledContactOptedOut(relay,phone)) return false;
  for (const i of initial ? [0,1] : [1]) {
    if ((await templates(c,names[i])).filter(t=>approved(t,p.language,i)).length!==1) return false;
  }
  return true;
}
export function confirmMed(req,res) {
  if (!enabled()) return res.sendStatus(503);
  return confirmSchedule(req,res,medPlan,eligible,store.request);
}
export function inboundMed(payload,secret,handled) {
  // STOP must still work when new bookings or delivery are disabled.
  return inboundSchedule(payload,secret,handled,async(db,k,route,m,reply)=>{
    if (m.payload?.startsWith("med:") && !enabled()) return true;
    return store.receive(db,k,route,m,reply);
  });
}
export async function runMed() {
  if (!enabled()) return;
  await runSchedule(purpose,row=>dispatchMed(row,{db:pool,key:key(),routeFor:forPhone,eligible,send}));
}
