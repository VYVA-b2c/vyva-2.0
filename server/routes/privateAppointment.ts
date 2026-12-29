import type {Request,Response} from "express";
import {pool} from "../db.js";
import {marketSender, registeredSenders} from "../lib/brainCoachWhatsAppRoutes.js";
import {hash, config, separateTrunk, selection, templateOK, templateName, invitation, agent, callBody, finishCall, voiceReady, replies, reserve, sent, decide, dueNow, purpose} from "../lib/privateAppointment.mjs";
import {scheduledContactOptedOut,liveScheduledRelayKey} from "./vyvaHealthScheduledLive.js";
import {getContactPolicyForDeployment} from "../lib/contactPolicyStore.js";
import {outboundDecision} from "../lib/outboundDecision.js";

function active(receiptOnly=false){
  const env=process.env,market=env.PRIVATE_CHECKIN_MARKET;
  if(!market)return null;
  const sender=marketSender(market);
  if(!sender||!env[sender.tokenEnv]||!env[sender.appSecretEnv])return null;
  return config(env,registeredSenders().filter(s=>s.id===sender.id||s.phoneId===sender.phoneId),Date.now(),receiptOnly);
}
type Booking=NonNullable<ReturnType<typeof active>>;
export async function finishPrivateCall(payload:unknown){
  const c=active(true);
  if(c)await finishCall(pool,c,payload);
}
const wizard="https://vyva-demo.mokadigital.chatgpt.site";
const opts=()=>({redirect:"error" as const,signal:AbortSignal.timeout(6000)});
async function allowed(phone:string,channel:"whatsapp_outbound"|"voice_outbound",at=Date.now()) {
  const key=liveScheduledRelayKey();
  if(!key||!["1","true"].includes(process.env.META_VYVA_HEALTH_SEND_ENABLED??"")||
      await scheduledContactOptedOut(key,phone))return false;
  const policy=await getContactPolicyForDeployment("vyva_private_checkin");
  const local_time=new Intl.DateTimeFormat("fr-FR",{timeZone:"Europe/Paris",hour:"2-digit",minute:"2-digit"}).format(at);
  // This isolated invitation has a single possible call and no resident profile.
  return outboundDecision({policy,local_time,calls_today:0,purpose,requested_channel:channel}).decided_channel===channel;
}
export async function graph(c:Pick<Booking,'route'>,path:string,body?:object){
  const res=await fetch("https://graph.facebook.com/v27.0/"+path,{...opts(),
    headers:{authorization:"Bearer "+process.env[c.route.tokenEnv],"content-type":"application/json"},
    ...(body?{method:"POST",body:JSON.stringify(body)}:{})});
  if(!res.ok)throw Object.assign(Error("Meta unavailable"),{metaStatus:res.status});
  return await res.json() as {status?:string;display_phone_number?:string;data?:unknown[];messages?:{id?:string}[]};
}
async function senderReady(c:Booking,language:string){
    const [number,templates]=await Promise.all([
      graph(c,c.route.phoneId+"?fields=display_phone_number,status"),
      graph(c,c.route.accountId+"/message_templates?name="+templateName+"&fields=name,status,language,category,components")
    ]);
    return number.status==="CONNECTED" && number.display_phone_number?.replace(/\D/g,"")===c.route.digits &&
       templateOK(templates.data,language);
}

// No writes or dispatch. Only the invitation holder can run these readiness checks.
export async function checkAppointment(req:Request,res:Response) {
  res.setHeader("Cache-Control","no-store");
  const c=active();
  if(!c || typeof req.body?.invite!=="string" || hash(req.body.invite)!==c.invite)return res.sendStatus(403);
  const env=process.env;
  const language=req.body.language??c.route.language;
  if(!["es","fr"].includes(language))return res.sendStatus(403);
  let stage="configuration";
  try{
    if(!env.CRON_SECRET || !env.ELEVENLABS_API_KEY ||
       env.PRIVATE_CHECKIN_VOICE_READY!=="1")return res.status(503).json({stage});
    stage="line";
    if(!await isolatedLine(c,env.ELEVENLABS_API_KEY,language))return res.status(503).json({stage});
    stage="sender";
    if(!await senderReady(c,language))return res.status(503).json({stage});
    stage="policy";
    if(!await allowed(c.phone,"whatsapp_outbound") || !await allowed(c.phone,"voice_outbound"))
      return res.status(403).json({stage});
    stage="storage";
    const prior=await pool.query("select id,provider_message_id,metadata from communications_log where id=$1",[c.id]);
    return res.json({ready:prior.rows.length===0});
  }catch{return res.status(503).json({stage})}
}

export async function requestAppointment(req:Request,res:Response) {
  res.setHeader("Cache-Control","no-store");
  const c=active();
  const chosen=selection(req.body,c);
  if(!c || req.get("origin")!==wizard || !chosen)return res.sendStatus(403);
  const {due,language}=chosen;
  try {
    if(process.env.PRIVATE_CHECKIN_VOICE_READY!=="1" || !process.env.CRON_SECRET || !process.env.ELEVENLABS_API_KEY ||
       !await isolatedLine(c,process.env.ELEVENLABS_API_KEY,language) || !await allowed(c.phone,"whatsapp_outbound") ||
       !await allowed(c.phone,"voice_outbound",due))return res.sendStatus(403);
    if(!await senderReady(c,language))return res.status(409).json({status:"unavailable"});
    if(!selection(req.body,c)||!await reserve(pool,c,chosen))return res.sendStatus(409);
    const response=await graph(c,c.route.phoneId+"/messages",invitation(c,chosen));
    await sent(pool,c,response.messages?.[0]?.id);
    return res.json({status:"awaiting_confirmation"});
  }catch{return res.sendStatus(503)}
}

export async function handlePrivateReplies(payload:unknown,secret:string) {
  const handled=new Set<string>();
  const c=active();
  if(c&&process.env[c.route.appSecretEnv]===secret)for(const d of replies(payload,c)){
    await decide(pool,c,d);
    handled.add(d.message);
  }
  return handled;
}

export async function isolatedLine(c:Pick<Booking,'route'>,key:string,language:string,check?:(info:unknown)=>boolean,pin=process.env.PRIVATE_CHECKIN_TRUNK_HASH){
  const response=await fetch("https://api.elevenlabs.io/v1/convai/phone-numbers",{...opts(),headers:{"xi-api-key":key}});
  if(!response.ok)return false;
  if(!separateTrunk(await response.json(),c,pin))return false;
  const info=await fetch("https://api.elevenlabs.io/v1/convai/agents/"+agent,{...opts(),headers:{"xi-api-key":key}});
  if(!info.ok)return false;
  const config=await info.json();
  return voiceReady(config,language)&&(!check||check(config));
}
// Reconcile only the recorded dispatch. No retry or transcript storage.
async function reconcile(c:Booking,key:string){
  const pending=await pool.query(`select metadata->>'conversation' as conversation
    from communications_log where id=$1 and recipient=$2 and purpose=$3
    and metadata->>'phase'='dispatched' and metadata->>'line'=$4
    and (metadata->>'due')::bigint between extract(epoch from clock_timestamp())*1000-1800000
      and extract(epoch from clock_timestamp())*1000`,[c.id,c.recipient,purpose,c.route.line]);
  const id=pending.rows[0]?.conversation;
  if(typeof id!=="string"||!/^conv_[a-zA-Z0-9_-]+$/.test(id))return;
  const response=await fetch("https://api.elevenlabs.io/v1/convai/conversations/"+id,
    {...opts(),headers:{"xi-api-key":key}});
  if(!response.ok)return;
  const data=await response.json() as {conversation_id?:string};
  if(data.conversation_id===id)await finishCall(pool,c,{type:"post_call_transcription",data});
}

export async function runAppointment(){
  const env=process.env,c=active(),key=env.ELEVENLABS_API_KEY;
  if(!env.CRON_SECRET || env.PRIVATE_CHECKIN_VOICE_READY!=="1" || !key)return;
  if(!c){
    const receipt=active(true);
    if(receipt)return reconcile(receipt,key);
    return;
  }
  const language=await dueNow(pool,c);
  if(!language)return reconcile(c,key);
  if(!await allowed(c.phone,"voice_outbound") || !await isolatedLine(c,key,language) || !await dueNow(pool,c,language))return;
  // Never retry an ambiguous provider response.
  const result=await fetch("https://api.elevenlabs.io/v1/convai/sip-trunk/outbound-call",{
    ...opts(),method:"POST",headers:{"xi-api-key":key,"content-type":"application/json"},
    body:JSON.stringify(callBody(c,language))
  });
  const reply=await result.json() as {success?:boolean;conversation_id?:string};
  if(!result.ok || reply.success!==true || typeof reply.conversation_id!=="string" || !reply.conversation_id)throw Error("Call unconfirmed");
  await pool.query("update communications_log set metadata=metadata||jsonb_build_object('phase','dispatched','conversation',$2::text) where id=$1 and purpose=$3 and metadata->>'phase'='claimed'",[c.id,reply.conversation_id,purpose]);
}
