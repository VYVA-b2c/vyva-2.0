import { reveal } from "./publicCheckin.mjs";
import { tracked } from "./clockTrial.mjs";
import { noticeCurrent, noticeIds, processNotice, registration } from "./medNotices.mjs";
import { purpose, store } from "./clockReminder.mjs";

const day=86400000;
const maxDelay=15*60000;

// This switch is additional to the existing Med, relay and Meta send gates.
export function noticesEnabled(env,enabled) {
  return env.MED_TRIAL_NOTICES_ENABLED==="true" && enabled();
}

export async function deliverNotice(event,deps) {
  const {db,key,routeFor,graph,send,enabled,optedOut,clock=Date.now}=deps;
  const {plan:p,id,kind}=event;
  if (!enabled() || !["ending","ended"].includes(kind) || !p?.trial || p.paid || p.subscriber ||
      p.trialOffers!==true || !p.sealedFirstName || !Number.isSafeInteger(p.trialEndsAt)) return false;
  const due=p.trialEndsAt-(kind==="ending"?day:0);
  const timely=()=>clock()>=due && clock()<due+maxDelay;
  if (!timely()) return false;
  const phone=reveal(key,p.number);
  if (!/^\+(?:33[67]|34[67])\d{8}$/.test(phone) || store.owner(key,phone).id!==id) return false;
  const c=routeFor(phone);
  if (!c || !phone.startsWith(c.route.prefix) || c.route.phoneId!==p.sender ||
      c.route.line!==p.line || !noticeIds[c.route.accountId]?.[p.language]?.[kind]) return false;
  const current=async()=>{
    if (!enabled() || !timely() || await optedOut(phone,p.confirmed)!==false) return false;
    const metadata=await store.read(db,id);
    return noticeCurrent(metadata,event) && enabled() && timely();
  };
  if (!await current()) return false;
  // Read the owning WABA, not a cached status or a name-only translation.
  const expected=registration(p.language,kind);
  const result=await graph(c,c.route.accountId+
    "/message_templates?name_or_content=vyva_med_&fields=id,name,language,category,status,components&limit=100");
  if (!Array.isArray(result?.data) || result.paging?.next) return false;
  const matches=result.data.filter(r=>r?.name===expected.name && r.language===expected.language);
  if (matches.length!==1) return false;
  // processNotice verifies ID, approval, category, exact text, URL and buttons.
  return processNotice(db,key,purpose,{...event,at:clock()},c.route,matches[0],async body=>{
    if (!await current()) return null;
    return tracked(db,c.route,phone,kind,body,async payload=>{
      // Re-read consent after the receipt reservation. Never retry an
      // ambiguous send, including a timeout after Meta accepted the request.
      if (!await current()) throw Error("Med notice no longer eligible");
      return send(c,payload);
    });
  });
}

// Keep notice failures independent of due medication reminders.
export async function dispatchNotices(events,deps) {
  if (!deps.enabled()) return;
  let errors=0;
  const pending=events.values();
  await Promise.all(Array.from({length:Math.min(4,events.length)},async()=>{
    for (const event of pending) {
      try { await deliverNotice(event,deps); }
      catch { errors++; }
    }
  }));
  if (errors) throw Error("Med trial notice delivery incomplete");
}
