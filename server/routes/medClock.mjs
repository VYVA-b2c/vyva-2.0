import {createHash} from "node:crypto";
import {pool} from "../db.js";
import {send,forPhone,runSchedule,key} from "./publicBrain.mjs";
import {liveScheduledRelayKey,scheduledContactOptedOut} from "./vyvaHealthScheduledLive.js";
import {graph} from "./privateAppointment.js";
import {blocked,medChoice} from "../lib/clockChoice.mjs";
import {medReceipt} from "../lib/clockTrial.mjs";
import {medPlan,medTemplatesReady,purpose,store,dispatchMed} from "../lib/clockReminder.mjs";
import {reveal} from "../lib/publicCheckin.mjs";
import {activateTrial,medUsageId} from "../lib/clockWindow.mjs";
import {dueNotices,sendShared,dismissShared} from "../lib/clockDelivery.mjs";
const hash=x=>createHash("sha256").update(x).digest("hex");
const open=()=>Date.now()<Date.parse("2026-12-29T13:00Z") && process.env.MED_REMINDERS_ENABLED==="false" &&
  process.env.MED_TRIAL_NOTICES_ENABLED!=="true" && process.env.VYVA_TRIAL_NOTICES_ENABLED!=="true" && !!key() && !!process.env.CRON_SECRET && ["1","true"].includes(process.env.META_VYVA_HEALTH_SEND_ENABLED);
const target=(route,phone)=>route?.accountId==="1154439700568227"&&route.phoneId==="1415540394986232"&&
  hash(phone)==="5b2e1e958d887b04f0d08eff0ff0b991643af90468888b8a44954f62148ea819";
const denied=async(phone,created)=>{
  const c=forPhone(phone),relay=liveScheduledRelayKey();
  return !open()||!relay||!target(c?.route,phone)||await blocked(pool,c.key,relay,c.route,phone,await scheduledContactOptedOut(relay,phone),created);
};
async function transmit(c,b){
  const phone="+"+b.to;
  if(!open()||!target(c.route,phone)||b.type!=="template"||b.template.language.code!=="en_GB"||
    !/^vyva_(med_schedule|med_reminder|trial_ending|trial_ended)_v1$/.test(b.template.name)||await denied(phone))throw Error("Closed");
  const claimed=await pool.query("insert into communications_log(id,channel,recipient,purpose,status,metadata) values($1,'whatsapp',$2,'test1635_claim','accepted',$3) on conflict(id) do nothing returning id",
    [hash(purpose+b.template.name).slice(0,32),hash(phone),JSON.stringify({name:b.template.name})]);
  if(!claimed.rows.length||!open()||await denied(phone))throw Error("Duplicate or stopped");
  return send(c,b);
}
export async function clockInbound(db,k,route,m){
  if(!open()||!target(route,m.from))return false;
  const choice=await medChoice(db,k,route,m);
  const c=forPhone(m.from);
  if(choice?.allow){
    if(!choice.fresh||await denied(m.from)||!await medTemplatesReady(c,"en",true,graph))return true;
    const time=new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Madrid",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(Date.now()+4*60000);
    const plan=medPlan({phone:m.from,language:"en",days:"1234567",timeZone:"Europe/Madrid",times:[time],consent:true,trialOffers:true,firstName:"Test"});
    if(plan&&!await store.read(db,store.owner(k,m.from).id))await store.request(db,k,route,m.from,plan,b=>transmit(c,b));
    return true;
  }
  if(m.payload?.startsWith("med:later:")){
    await dismissShared(db,route,m);
    return false;
  }
  if(choice||m.payload?.startsWith("med:")){
    if(m.payload?.endsWith(":yes")){
      const row=await store.read(db,store.owner(k,m.from).id);
      if(!row?.pending||await denied(m.from,row.pending.created))return true;
    }
    await store.receive(db,k,route,m,async()=>{});
    return !choice;
  }
  return false;
}
export async function clockReceipt(db,route,event){
  if(target(route,event.recipient))await medReceipt(db,route,event);
}
export async function clockTick(){
  if(!open())return;
  await pool.query("insert into communications_log(id,channel,recipient,purpose,status,metadata) values('d5e0d21a-921b-474d-80e9-4c9f952e9c88','internal','clock','test1635_tick','accepted','{}') on conflict(id) do update set sent_at=now() where communications_log.purpose='test1635_tick'");
  const deps={db:pool,key:key(),routeFor:forPhone,send:transmit,graph,enabled:open,optedOut:denied,
    eligible:async(c,phone,p)=>!await denied(phone,p.confirmed)&&await medTemplatesReady(c,p.language,false,graph)};
  await runSchedule(purpose,row=>dispatchMed(row,deps));
  const {rows}=await pool.query("select id,metadata from communications_log where purpose=$1 and metadata ? 'active'",[purpose]);
  for(const {id,metadata} of rows){
    const p=metadata.active;
    if(!p?.trial || !p.last || p.outcome!=="claimed")continue;
    const phone=reveal(key(),p.number);
    if(await denied(phone,p.confirmed)||store.owner(key(),phone).id!==id)continue;
    const {rows:delivered}=await pool.query("select kind from vyva_private.med_delivery where subject=$1 and state in ('read','delivered')",[medUsageId(phone)]);
    const got=kind=>delivered.some(r=>r.kind===kind);
    if(!got("reminder"))continue;
    const other=await activateTrial(pool,phone,Date.now()+60000);
    if(other?.trial!==p.trial||other.trialEndsAt!==p.trialEndsAt)throw Error("Trial mismatch");
    if(got("ended")){
      await store.change(pool,id,metadata,{...metadata,active:null,verified:true});
      continue;
    }
    const at=p.trialEndsAt-(got("ending")?0:86400000);
    for(const e of await dueNotices(pool,at)){
      if(e.id===id)await sendShared(e,{...deps,clock:()=>at});
    }
  }
}
