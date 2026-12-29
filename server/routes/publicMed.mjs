import {clockInbound,clockReceipt,clockTick} from "./medClock.mjs";
import { blocked, medChoice } from "../lib/medChoice.mjs";
import { dueNotices, sendShared, dismissShared } from "../lib/sharedNotices.mjs";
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
async function denied(c,phone,created){
  const relay=liveScheduledRelayKey();
  if(!relay||!c)return true;
  return blocked(pool,c.key,relay,c.route,phone,await scheduledContactOptedOut(relay,phone),created);
}
async function eligible(c,phone,p,initial=false) {
  const relay=liveScheduledRelayKey();
  if (!enabled() || !relay || !phone.startsWith(c.route.prefix) ||
      await denied(c,phone,p.confirmed)) return false;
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
    if(await clockInbound(db,k,route,m))return true;
    if(m.payload?.startsWith("med:later:") && process.env.B2C_TRIAL_KEY) await dismissShared(db,route,m);
    const choice=await medChoice(db,k,route,m);
    if(choice?.allow)return true;
    if (m.payload?.endsWith(":yes") && m.payload.startsWith("med:") && enabled()) {
      const row=await store.read(db,store.owner(k,m.from).id);
      if(!row?.pending || await denied({key:k,route},m.from,row.pending.created))return true;
    }
    if (m.payload?.startsWith("med:") && !m.payload.startsWith("med:later:") && !enabled()) return true;
    return store.receive(db,k,route,m,reply);
  }, enabled() ? medReceipt : clockReceipt);
}
const offersEnabled=()=>process.env.VYVA_TRIAL_NOTICES_ENABLED==="true" &&
  process.env.B2C_PUBLIC_TRIAL==="true" && !!key() && !!process.env.CRON_SECRET &&
  !!liveScheduledRelayKey() && ["true","1"].includes(process.env.META_VYVA_HEALTH_SEND_ENABLED);

export async function runMed() {
  if(!enabled()&&!offersEnabled())return clockTick();
  const deps={db:pool,key:key(),routeFor:forPhone,eligible,send,graph};
  // Slow Graph reads must not delay a time-sensitive reminder.
  const reminders=enabled() ? runSchedule(purpose,row=>{
    // Keep an expired consent source until the final notice has been evaluated.
    const plan=row.metadata?.active;
    if(plan?.trial && plan.trialEndsAt<=Date.now())return;
    return dispatchMed(row,deps);
  }) : Promise.resolve();
  const result=Promise.allSettled([reminders]);
  let failures=0;
  try {
    if (offersEnabled()) {
      const events=await dueNotices(pool,Date.now());
      const pending=events.values();
      await Promise.all(Array.from({length:Math.min(4,events.length)},async()=>{
        for (const event of pending) {
          try {
            await sendShared(event,{...deps,enabled:offersEnabled,
              optedOut:async(phone,created,source)=>{
                const relay=liveScheduledRelayKey();
                if(!relay || await scheduledContactOptedOut(relay,phone)!==false)return true;
                return source===purpose ? denied(forPhone(phone),phone,created) : false;
              }});
          } catch { failures++; }
        }
      }));
    }
  } finally {
    if ((await result)[0].status==="rejected") failures++;
    if(enabled()) await maintainMed(pool);
  }
  if(failures)throw Error("VYVA trial notice delivery incomplete");
}

export function accountMed(req,res) {
  return handleAccountMed(req,res,{pool,key,enabled,forPhone,eligible,send});
}
