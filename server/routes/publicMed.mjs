import { blocked, medChoice } from "../lib/medChoice.mjs";
import { dueNotices, sendShared, dismissShared } from "../lib/sharedNotices.mjs";
import { handleAccountMed } from "./accountMed.mjs";
import { medReceipt, canBookMed } from "../lib/medTrial.mjs";
import { graph } from "./privateAppointment.js";
import { pool } from "../db.js";
import { maintainMed, medTemplatesReady, dispatchMed, nextMed, medPlan, purpose, store } from "../lib/medReminder.mjs";
import { confirmSchedule, forPhone, inboundSchedule, key, runSchedule, send } from "./publicBrain.mjs";
import { scheduledContactOptedOut, liveScheduledRelayKey } from "./vyvaHealthScheduledLive.js";

// Authorise the actual E.164 destination and verified WABA together. Locale,
// time zone and caller-supplied country are never routing authority.
function market(phone,route) {
  if(typeof phone!=="string" || !/^\+(33|34)[67]\d{8}$/.test(phone))return;
  if(phone.startsWith("+34") && route?.prefix==="+34" && route.accountId==="1154439700568227")return "ES";
  if(phone.startsWith("+33") && route?.prefix==="+33" && route.accountId==="1851759699426948")return "FR";
}
function marketOn(group,country) {
  return !!country && process.env[group+"_"+country+"_ENABLED"]==="true";
}
function anyMarket(group) {
  return marketOn(group,"ES") || marketOn(group,"FR");
}
function enabled() {
  const env = process.env;
  return anyMarket("MED_REMINDERS") && !!key() && env.MED_REMINDERS_ENABLED === "true"
    && /^[a-f0-9]{64}$/.test(env.B2C_TRIAL_KEY ?? "") && !!env.CRON_SECRET
    && ["true","1"].includes(env.META_VYVA_HEALTH_SEND_ENABLED);
}
function allowed(phone,route) {
  return enabled() && marketOn("MED_REMINDERS",market(phone,route));
}
function medRoute(phone) {
  if(typeof phone!=="string")return;
  const c=forPhone(phone);
  return allowed(phone,c?.route) ? c : undefined;
}
function guardedSend(check,transport) {
  return (c,body)=>{
    if(!check("+"+body.to,c.route))throw Error("Destination disabled");
    return transport(c,body);
  };
}
async function denied(c,phone,created){
  const relay=liveScheduledRelayKey();
  if(!relay||!c)return true;
  return blocked(pool,c.key,relay,c.route,phone,await scheduledContactOptedOut(relay,phone),created);
}
async function eligible(c,phone,p,initial=false) {
  const relay=liveScheduledRelayKey();
  if (!allowed(phone,c.route) || !relay ||
      await denied(c,phone,p.confirmed)) return false;
  if (initial && !p.paid && !await canBookMed(pool,phone,nextMed(p,Date.now()))) return false;
  return medTemplatesReady(c, p.language, initial, graph);
}
export function confirmMed(req,res) {
  if (!enabled()) return res.sendStatus(503);
  return confirmSchedule(req,res,medPlan,eligible,(db,k,route,phone,plan,deliver)=>{
    if(!allowed(phone,route))return false;
    return store.request(db,k,route,phone,plan,body=>{
      if(!allowed(phone,route) || body.to!==phone.slice(1))throw Error("Destination disabled");
      return deliver(body);
    });
  });
}
export function inboundMed(payload,secret,handled) {
  // STOP must still work when new bookings or delivery are disabled.
  return inboundSchedule(payload,secret,handled,async(db,k,route,m,reply)=>{
    if(m.payload?.startsWith("med:later:") && process.env.B2C_TRIAL_KEY) await dismissShared(db,route,m);
    const choice=await medChoice(db,k,route,m);
    if(choice?.allow)return true;
    if (!allowed(m.from,route) && m.payload?.startsWith("med:") && !m.payload.startsWith("med:later:")) return true;
    if (m.payload?.endsWith(":yes") && m.payload.startsWith("med:")) {
      const row=await store.read(db,store.owner(k,m.from).id);
      if(!row?.pending || await denied({key:k,route},m.from,row.pending.created))return true;
    }
    return store.receive(db,k,route,m,body=>allowed(m.from,route) ? reply(body) : undefined);
  }, enabled() ? medReceipt : undefined);
}
const offersEnabled=()=>anyMarket("VYVA_TRIAL_NOTICES") && process.env.VYVA_TRIAL_NOTICES_ENABLED==="true" &&
  process.env.B2C_PUBLIC_TRIAL==="true" && !!key() && !!process.env.CRON_SECRET &&
  !!liveScheduledRelayKey() && ["true","1"].includes(process.env.META_VYVA_HEALTH_SEND_ENABLED);

export async function runMed() {
  const deps={db:pool,key:key(),routeFor:medRoute,eligible,send:guardedSend(allowed,send),graph};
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
            // Notices are shared across programmes. Med-sourced notices
            // additionally require Med Manager to be live in the same market.
            const noticeAllowed=(phone,route)=>offersEnabled() &&
              marketOn("VYVA_TRIAL_NOTICES",market(phone,route)) &&
              (event.purpose!==purpose || allowed(phone,route));
            await sendShared(event,{...deps,enabled:offersEnabled,
              routeFor:phone=>{
                const c=forPhone(phone);
                return noticeAllowed(phone,c?.route) ? c : undefined;
              },send:guardedSend(noticeAllowed,send),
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
  return handleAccountMed(req,res,{pool,key,enabled:phone=>!!medRoute(phone),
    forPhone:medRoute,eligible,send:guardedSend(allowed,send)});
}
