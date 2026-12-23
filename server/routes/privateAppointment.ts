import type {Request,Response} from "express";
import {pool} from "../db.js";
import {marketSender} from "../lib/brainCoachWhatsAppRoutes.js";
import {hash, config, separateTrunk, validate, templateOK, templateName, invitation, pinned, replies, reserve, sent, decide, dueNow, purpose} from "../lib/privateAppointment.mjs";
import {scheduledContactOptedOut,liveScheduledRelayKey} from "./vyvaHealthScheduledLive.js";
import {getContactPolicyForDeployment} from "../lib/contactPolicyStore.js";
import {outboundDecision} from "../lib/outboundDecision.js";

const agent="agent_1701mac6v9ezew4anvyf6ftya8pd";
const line="phnum_2701m7tm3c8heb6rbfykgrs4yfr7";
const wizard="https://vyva-demo.mokadigital.chatgpt.site";
const opts=()=>({redirect:"error" as const,signal:AbortSignal.timeout(6000)});
async function allowed(phone:string,channel:"whatsapp_outbound"|"voice_outbound",at=Date.now()) {
  const key=liveScheduledRelayKey();
  const sender=marketSender("ES");
  if(!key || !["1","true"].includes(process.env.META_VYVA_HEALTH_SEND_ENABLED??"") || sender?.accountId!==pinned.accountId || sender.phoneId!==pinned.phoneId ||
     sender.tokenEnv!=="META_VYVA_HEALTH_ACCESS_TOKEN" || !process.env[sender.tokenEnv] ||
     await scheduledContactOptedOut(key,phone))return false;
  const policy=await getContactPolicyForDeployment("vyva_private_checkin");
  const local_time=new Intl.DateTimeFormat("fr-FR",{timeZone:"Europe/Paris",hour:"2-digit",minute:"2-digit"}).format(at);
  // This isolated invitation has a single possible call and no resident profile.
  return outboundDecision({policy,local_time,calls_today:0,purpose,requested_channel:channel}).decided_channel===channel;
}
async function graph(path:string,body?:object){
  const res=await fetch("https://graph.facebook.com/v27.0/"+path,{...opts(),
    headers:{authorization:"Bearer "+process.env.META_VYVA_HEALTH_ACCESS_TOKEN,"content-type":"application/json"},
    ...(body?{method:"POST",body:JSON.stringify(body)}:{})});
  if(!res.ok)throw Error("Meta unavailable");
  return await res.json() as {status?:string;display_phone_number?:string;data?:unknown[];messages?:{id?:string}[]};
}
async function senderReady(){
    const [number,templates]=await Promise.all([
      graph(pinned.phoneId+"?fields=display_phone_number,status"),
      graph(pinned.accountId+"/message_templates?name="+templateName+"&fields=name,status,language,category,components")
    ]);
    return number.status==="CONNECTED" && number.display_phone_number?.replace(/\D/g,"")===pinned.digits &&
       templateOK(templates.data);
}

// No writes or dispatch. Only the invitation holder can run these readiness checks.
export async function checkAppointment(req:Request,res:Response) {
  res.setHeader("Cache-Control","no-store");
  const c=config(process.env);
  if(!c || typeof req.body?.invite!=="string" || hash(req.body.invite)!==c.invite)return res.sendStatus(403);
  const env=process.env;
  let stage="configuration";
  try{
    if(!env.CRON_SECRET || !env.META_VYVA_HEALTH_APP_SECRET || !env.ELEVENLABS_API_KEY ||
       env.PRIVATE_CHECKIN_VOICE_READY!=="1")return res.status(503).json({stage});
    stage="line";
    if(!await isolatedLine(env.ELEVENLABS_API_KEY))return res.status(503).json({stage});
    stage="sender";
    if(!await senderReady())return res.status(503).json({stage});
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
  const c=config(process.env);
  if(!c || req.get("origin")!==wizard || !validate(req.body,c))return res.sendStatus(403);
  const due=req.body.due;
  try {
    if(process.env.PRIVATE_CHECKIN_VOICE_READY!=="1" || !process.env.CRON_SECRET || !process.env.ELEVENLABS_API_KEY ||
       !await isolatedLine(process.env.ELEVENLABS_API_KEY) || !await allowed(c.phone,"whatsapp_outbound") ||
       !await allowed(c.phone,"voice_outbound",due))return res.sendStatus(403);
    if(!await senderReady())return res.status(409).json({status:"unavailable"});
    if(!validate(req.body,c) || !await reserve(pool,c,due))return res.sendStatus(409);
    const response=await graph(pinned.phoneId+"/messages",invitation(c,due));
    await sent(pool,c,response.messages?.[0]?.id);
    return res.json({status:"awaiting_confirmation"});
  }catch{return res.sendStatus(503)}
}

export async function handlePrivateReplies(payload:unknown) {
  const handled=new Set<string>();
  const c=config(process.env);
  if(c)for(const d of replies(payload,c)){
    await decide(pool,c,d);
    handled.add(d.message);
  }
  return handled;
}

async function isolatedLine(key:string){
  const response=await fetch("https://api.elevenlabs.io/v1/convai/phone-numbers",{...opts(),headers:{"xi-api-key":key}});
  if(!response.ok)return false;
  return separateTrunk(await response.json(),line,process.env.PRIVATE_CHECKIN_TRUNK_HASH);
}
export async function runAppointment(){
  const env=process.env,c=config(env),key=env.ELEVENLABS_API_KEY;
  if(!c || !env.CRON_SECRET || env.PRIVATE_CHECKIN_VOICE_READY!=="1" || !key || !await dueNow(pool,c))return;
  if(!await allowed(c.phone,"voice_outbound") || !await isolatedLine(key) || !await dueNow(pool,c,true))return;
  // Never retry an ambiguous provider response.
  const result=await fetch("https://api.elevenlabs.io/v1/convai/sip-trunk/outbound-call",{
    ...opts(),method:"POST",headers:{"xi-api-key":key,"content-type":"application/json"},
    body:JSON.stringify({agent_id:agent,agent_phone_number_id:line,to_number:c.phone,
      conversation_initiation_client_data:{dynamic_variables:{preferred_language:"fr"}}})
  });
  const reply=await result.json() as {success?:boolean;conversation_id?:string};
  if(!result.ok || reply.success!==true || typeof reply.conversation_id!=="string" || !reply.conversation_id)throw Error("Call unconfirmed");
  await pool.query("update communications_log set metadata=metadata||jsonb_build_object('phase','dispatched','conversation',$2::text) where id=$1 and purpose=$3 and metadata->>'phase'='claimed'",[c.id,reply.conversation_id,purpose]);
}
