import {createHash,randomUUID} from "node:crypto";
import {message,medTemplatesReady} from "./medReminder.mjs";
import {registration,noticeRequest,registerNotice,dismissNotice} from "./medNotices.mjs";
import {protect} from "./publicCheckin.mjs";
import {tracked} from "./medTrial.mjs";

const id="8d2cfac4-dbde-4d36-96a1-621d2188fb03", purpose="med_demo_20261228";
const cutoff=Date.parse("2026-12-28T23:00:00Z");
const digest=s=>createHash("sha256").update(s).digest("hex");
export function target(route,phone){
  return route.phoneId==="1415540394986232" && route.accountId==="1154439700568227" &&
    digest(phone)==="5b2e1e958d887b04f0d08eff0ff0b991643af90468888b8a44954f62148ea819";
}
// Only invoked inside the verified inbound handler. No schedule, cron or customer trial.
export async function rehearse(db,key,route,m,graph,send){
  const env=process.env,phone=m.from,now=Date.now(),stamp=Date.parse(m.receivedAt);
  const closed=()=>Date.now()>=cutoff || env.MED_REMINDERS_ENABLED!=="false" ||
    env.MED_TRIAL_NOTICES_ENABLED==="true" || !["1","true"].includes(env.META_VYVA_HEALTH_SEND_ENABLED);
  if(!target(route,phone)||closed()||!Number.isFinite(stamp)||stamp<now-300000||stamp>now+30000)return false;
  const text=m.type==="text"?m.text.trim().toUpperCase():"";
  const update=async patch=>db.query("update communications_log set metadata=metadata || $3::jsonb where id=$1 and purpose=$2",[id,purpose,JSON.stringify(patch)]);
  const read=async()=> (await db.query("select metadata from communications_log where id=$1 and purpose=$2",[id,purpose])).rows[0]?.metadata;
  const stop=/^(STOP|UNSUBSCRIBE|ARR\u00caT|ARR\u00caTER|BAJA|PARAR|STOPP|ABMELDEN|DESUSCRIBIR|ABBRECHEN|ARRETER|CANCELAR|ANNULER)\b/u.test(text);
  if(stop||text==="START MED TEST"){
    await db.query("insert into communications_log(id,channel,recipient,purpose,status,metadata) values($1,'whatsapp',$2,$3,'accepted',$4::jsonb) on conflict(id) do nothing",
      [id,digest(phone),purpose,JSON.stringify({start:m.id,at:stamp,until:Math.min(cutoff,stamp+3600000),nonce:randomUUID(),stopped:stop})]);
    if(stop){await update({stopped:true});return false}
  }
  if(!text.endsWith("MED TEST")&&!m.payload?.startsWith("med:"))return false;
  const state=await read();
  if(!state||state.stopped||now>=state.until||stamp<state.at)return false;
  let kind;
  if(text==="START MED TEST"&&state.start===m.id)kind="schedule";
  else if(m.type==="button"&&state.schedule&&m.replyTo===state.schedule&&m.payload==="med:"+state.nonce+":no"){await update({stopped:true});return true}
  else if(m.type==="button"&&state.schedule&&m.replyTo===state.schedule&&m.payload==="med:"+state.nonce+":yes")kind="reminder";
  else if(text==="NEXT MED TEST"&&state.reminder)kind="ending";
  else if(text==="FINISH MED TEST"&&state.notice_ending)kind="ended";
  else if(m.payload?.startsWith("med:later:")){await dismissNotice(db,id,purpose,m,route);return true}
  else return false;
  if(state["claim_"+kind])return true;
  const c={route,key},p={language:"en",days:"1234567",times:["09:00"],timeZone:"Europe/Madrid"};
  let body,request,event;
  if(kind==="schedule"||kind==="reminder"){
    if(!await medTemplatesReady(c,"en",kind==="schedule",graph))return true;
    body=message(phone,p,kind==="schedule"?state.nonce:undefined);
  }else{
    const catalog=await graph(c,route.accountId+"/message_templates?name_or_content=vyva_med_&fields=id,name,language,category,status,components&limit=100");
    const expected=registration("en",kind);
    const matches=catalog.data.filter(t=>t.name===expected.name&&t.language===expected.language);
    if(matches.length!==1||catalog.paging?.next)return true;
    event={id,kind,at:now,plan:{...p,trial:id,trialOffers:true,number:protect(key,phone),sealedFirstName:protect(key,"Test"),sender:route.phoneId,line:route.line,trialEndsAt:now+(kind==="ending"?86400000:0)}};
    request=noticeRequest(event,key,route,matches[0]);if(!request)return true;
    body=request.body;
  }
  if(closed()||body.to!==phone.slice(1)||body.template.language.code!=="en_GB")return true;
  const claim=await db.query("update communications_log set metadata=metadata || $4::jsonb where id=$1 and purpose=$2 and metadata=$3::jsonb returning id",
    [id,purpose,JSON.stringify(state),JSON.stringify({["claim_"+kind]:true,...event?{[kind==="ending"?"medEndingAt":"medEndedAt"]:event.plan.trialEndsAt}:{}})]);
  if(!claim.rows.length)return true;
  const parent=await tracked(db,route,phone,kind,body,async payload=>{
    const latest=await read();
    if(closed()||!latest||latest.stopped||Date.now()>=latest.until||payload.to!==phone.slice(1))throw Error("Closed");
    return send(c,payload);
  });
  if(event)await registerNotice(db,id,purpose,event,request.nonce,parent,route);
  else await update({[kind]:parent});
  return true;
}
