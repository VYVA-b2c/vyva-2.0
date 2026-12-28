import {rehearse,target} from "../lib/medRehearsal.mjs";
import { dispatchNotices, noticesEnabled } from "../lib/medNoticeDelivery.mjs";
import { handleAccountMed } from "./accountMed.mjs";
import { medReceipt, canBookMed } from "../lib/medTrial.mjs";
import { graph } from "./privateAppointment.js";
import { pool } from "../db.js";
import { maintainMed, medTemplatesReady, dispatchMed, nextMed, medPlan, purpose, store } from "../lib/medReminder.mjs";
import { confirmSchedule, forPhone, inboundSchedule, key, runSchedule, send } from "./publicBrain.mjs";
import { scheduledContactOptedOut, liveScheduledRelayKey } from "./vyvaHealthScheduledLive.js";

function enabled() {
  const env = process.env;
  return !!key() && env.MED_REMINDERS_ENABLED === "true"
    && /^[a-f0-9]{64}$/.test(env.B2C_TRIAL_KEY ?? "") && !!env.CRON_SECRET
    && ["true","1"].includes(env.META_VYVA_HEALTH_SEND_ENABLED);
}
async function eligible(c,phone,p,initial=false) {
  const relay=liveScheduledRelayKey();
  if (!enabled() || !relay || !phone.startsWith(c.route.prefix) ||
      await scheduledContactOptedOut(relay,phone)) return false;
  if (initial && !p.paid && !await canBookMed(pool,phone,nextMed(p,Date.now()))) return false;
  return medTemplatesReady(c, p.language, initial, graph);
}
export function confirmMed(req,res) {
  if (!enabled()) return res.sendStatus(503);
  return confirmSchedule(req,res,medPlan,eligible,store.request);
}
export function inboundMed(payload,secret,handled) {
  // STOP must still work when new bookings or delivery are disabled.
  return inboundSchedule(payload,secret,handled,async(db,k,route,m,reply)=>{
    if (await rehearse(db,k,route,m,graph,send)) return true;
    if (m.payload?.startsWith("med:") && !m.payload.startsWith("med:later:") && !enabled()) return true;
    return store.receive(db,k,route,m,reply);
  }, enabled() ? medReceipt : async(db,route,event)=>{if(target(route,event.recipient))await medReceipt(db,route,event)});
}
export async function runMed() {
  if (!enabled()) return;
  const events=await maintainMed(pool);
  const deps={db:pool,key:key(),routeFor:forPhone,eligible,send};
  const results=await Promise.allSettled([
    runSchedule(purpose,row=>dispatchMed(row,deps)),
    dispatchNotices(events,{...deps,graph,
      enabled:()=>noticesEnabled(process.env,enabled),
      optedOut:async phone=>{
        const relay=liveScheduledRelayKey();
        return !relay || await scheduledContactOptedOut(relay,phone);
      }
    })
  ]);
  if (results.some(r=>r.status==="rejected")) throw Error("Med dispatch incomplete");
}

export function accountMed(req,res) {
  return handleAccountMed(req,res,{pool,key,enabled,forPhone,eligible,send});
}
