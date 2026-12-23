import {approved,alertTemplate,deliverAlerts} from "../lib/trustedCheckin.mjs";
import {effectiveDailyCallLimit} from "../../shared/contactPolicy.js";
import {reveal,reserveAlertCall} from "../lib/publicCheckin.mjs";
import {pool} from "../db.js";
import {marketSender, registeredSenders} from "../lib/brainCoachWhatsAppRoutes.js";
import {healthInboundMessages} from "../lib/vyvaHealthInbound.js";
import {routeFor,agent} from "../lib/privateAppointment.mjs";
import type {Request,Response} from "express";
import {inviteName,readyInvite,schedule,invite,nextDue,dispatch,finish,receive,purpose,remember,templateName,isUtility,locale} from "../lib/publicCheckin.mjs";
import {scheduledContactOptedOut,liveScheduledRelayKey} from "./vyvaHealthScheduledLive.js";
import {getContactPolicyForDeployment} from "../lib/contactPolicyStore.js";
import {outboundDecision} from "../lib/outboundDecision.js";
import {graph,isolatedLine} from "./privateAppointment.js";

function active(){
  const env=process.env, key=env.B2C_CHECKIN_SCHEDULE_KEY;
  if(env.VERCEL_ENV!=="production"||!key||!/^[a-f0-9]{64}$/.test(key))return;
  const sender=marketSender("ES");
  if(!sender||!env[sender.tokenEnv]||!env[sender.appSecretEnv])return;
  const route=routeFor("+34", {PRIVATE_CHECKIN_MARKET:"ES"},registeredSenders().filter(s=>s.id===sender.id));
  if(!route)return;
  return {key,route};
}
type Context=NonNullable<ReturnType<typeof active>>;
async function alertReady(c:Context,phone:string,language:string,leg:string,dispatching=false){
  const relay=liveScheduledRelayKey(),apiKey=process.env.ELEVENLABS_API_KEY;
  if(!relay||!apiKey||await scheduledContactOptedOut(relay,phone))return false;
  if(dispatching){
    const policy=await getContactPolicyForDeployment("vyva_b2c_checkin");
    const requested_channel=leg==="whatsapp"?"whatsapp_outbound":"voice_outbound";
    const local_time=new Intl.DateTimeFormat("fr-FR",{timeZone:"Europe/Paris",hour:"2-digit",minute:"2-digit"}).format(Date.now());
    if(outboundDecision({policy,local_time,calls_today:0,purpose:"checkin",requested_channel}).decided_channel!==requested_channel)return false;
  }
  if(leg==="whatsapp"){
    if(!["1","true"].includes(process.env.META_VYVA_HEALTH_SEND_ENABLED??""))return false;
    const templates=await graph(c,c.route.accountId+"/message_templates?name="+alertTemplate+"&fields=name,status,language,category,components");
    return templates.data?.filter(t=>approved(t,language,locale(language))).length===1;
  }
  const id=process.env.CHECKIN_TRUSTED_AGENT_ID;
  if(!id||id===agent||!/^agent_[a-zA-Z0-9_]+$/.test(id)||!await isolatedLine(c,apiKey,language))return false;
  const response=await fetch("https://api.elevenlabs.io/v1/convai/agents/"+id,
    {headers:{"xi-api-key":apiKey},redirect:"error",signal:AbortSignal.timeout(6000)});
  if(!response.ok)return false;
  const info=await response.json();
  return info.agent_id===id && info.platform_settings?.overrides?.conversation_config_override?.agent?.language===true &&
    (info.conversation_config?.agent?.language===language||!!info.conversation_config?.language_presets?.[language]);
}
function eligibility(c:Context){
  const checks=new Map<string,Promise<boolean>>();
  return async (phone:string,at:number,retry:boolean,count:number,language:string,channel="phone")=>{
    const relay=liveScheduledRelayKey(),apiKey=process.env.ELEVENLABS_API_KEY;
    if(!relay||!apiKey||!process.env.CRON_SECRET||!["1","true"].includes(process.env.META_VYVA_HEALTH_SEND_ENABLED??"")||
      await scheduledContactOptedOut(relay,phone))return false;
    if(channel==="whatsapp"){
      const name="wa:"+language;
      if(!checks.has(name))checks.set(name,graph(c,c.route.accountId+"/message_templates?name="+templateName+"&fields=name,status,language,category,components")
        .then(r=>r.data?.filter(t=>isUtility(t,language)).length===1));
      if(!await checks.get(name))return false;
    }
    const policy=await getContactPolicyForDeployment("vyva_b2c_checkin");
    const local_time=new Intl.DateTimeFormat("fr-FR",{timeZone:"Europe/Paris",hour:"2-digit",minute:"2-digit"}).format(at);
    // Only the recipient's explicitly confirmed B2C schedule and selected
    // retries run at any hour. Keep the shared policy and daily limits intact.
    const scheduledPolicy={...policy,quietHoursStart:policy.quietHoursEnd};
    const requested_channel=channel==="whatsapp"?"whatsapp_outbound":"voice_outbound";
    if(outboundDecision({policy:scheduledPolicy,local_time,calls_today:count,purpose:retry?"checkin_retry":"checkin",requested_channel}).decided_channel!==requested_channel)return false;
    if(!checks.has(language))checks.set(language,isolatedLine(c,apiKey,language));
    if(!await checks.get(language))throw Error("Check-in voice route unavailable");
    return true;
  };
}

// Both Meta endpoints verify the raw signature before invoking this function.
export async function receiveCheckins(payload:unknown,secret:string,handled:Set<string>){
  const c=active();
  if(!c||secret!==process.env[c.route.appSecretEnv])return;
  const allowed=eligibility(c);
  const reply=async(phone:string,body:string)=>{
    const response=await graph(c,c.route.phoneId+"/messages",{messaging_product:"whatsapp",to:phone.slice(1),type:"text",text:{body}});
    if(!response.messages?.[0]?.id)throw Error("Missing check-in receipt");
  };
  for(const m of healthInboundMessages(payload,c.route.phoneId,c.route.accountId)){
    if(await receive(pool,c.key,c.route,m,allowed,reply))handled.add(m.id);
  }
}
async function memory(input: Record<string, unknown>) {
  const { production } = await import("../memory/production.js");
  const store = await production();
  return store.checkin(input);
}

export async function finishCheckin(payload:unknown){
  const c=active();
  if(!c)return;
  await finish(pool,c.key,c.route,payload);
  if(process.env.CHECKIN_MEMORY_ENABLED==="true")
    await remember(pool,c.key,c.route,payload,memory).catch(() => {
      // Do not pass database/provider errors or webhook contents into request logs.
      throw new Error("Check-in memory unavailable");
    });
}

export async function runCheckins(){
  const c=active(),apiKey=process.env.ELEVENLABS_API_KEY;
  if(!c||!apiKey||!process.env.CRON_SECRET)return;
  const headers={"xi-api-key":apiKey,"content-type":"application/json"};
  const base="https://api.elevenlabs.io/v1/convai/";
  await dispatch(pool,c.key,c.route,eligibility(c),async(body:unknown)=>{
    const response=await fetch(base+"sip-trunk/outbound-call",{method:"POST",headers,redirect:"error",signal:AbortSignal.timeout(8000),body:JSON.stringify(body)});
    if(!response.ok)throw Error("Check-in call not acknowledged");
    return response.json();
  },Date.now(),async(phone:string,language:string)=>{
    const response=await graph(c,c.route.phoneId+"/messages",{
      messaging_product:"whatsapp",to:phone.slice(1),type:"template",
      template:{name:templateName,language:{code:locale(language)},components:["well","call"].map((action,index)=>({
        type:"button",sub_type:"quick_reply",index:String(index),parameters:[{type:"payload",payload:"vyva_checkin_"+action}]
      }))}
    });
    return response.messages?.[0]?.id;
  },memory);
  if(process.env.CHECKIN_MEMORY_ENABLED==="true"){
    const pendingRemoval=await pool.query("select id from communications_log where purpose=$1 and metadata->>'forget'='true' limit 20",[purpose]);
    for(const {id} of pendingRemoval.rows)await memory({id,purpose,remove:true}).catch(()=>undefined);
  }
  // Only reconcile conversations we actually dispatched. Never redial on transport failure.
  const pending=await pool.query(`select metadata->>'conversation' as cid from communications_log where purpose=$1
    and metadata->>'phase'='active' and metadata->>'outcome'='dispatched'
    and (metadata->>'claim')::bigint between $2 and $3 order by metadata->>'claim' desc`,[purpose,Date.now()-1800000,Date.now()-30000]);
  const queue=pending.rows.slice();
  await Promise.all(Array.from({length:Math.min(6,queue.length)},async()=>{
    while(queue.length){
      const id=queue.shift()?.cid;
      if(typeof id!=="string"||!/^conv_[a-zA-Z0-9_-]+$/.test(id))continue;
      const response=await fetch(base+"conversations/"+id,{headers,redirect:"error",signal:AbortSignal.timeout(6000)});
      if(!response.ok)continue;
      const data=await response.json() as {conversation_id?:string;agent_id?:string};
      if(data.conversation_id===id&&data.agent_id===agent)await finish(pool,c.key,c.route,{type:"post_call_transcription",data});
    }
  }));
  await deliverAlerts(pool,purpose,c.key,c.route,reveal,
    (phone:string,language:string,leg:string)=>alertReady(c,phone,language,leg,true),
    async(phone:string,language:string,leg:string,token:string)=>{
      if(leg==="whatsapp"){
        const result=await graph(c,c.route.phoneId+"/messages",{
          messaging_product:"whatsapp",to:phone.slice(1),type:"template",
          template:{name:alertTemplate,language:{code:locale(language)},components:[
            {type:"button",sub_type:"quick_reply",index:"0",parameters:[{type:"payload",payload:"weekly:trusted:"+token}]}
          ]}
        });
        return result.messages?.[0]?.id;
      }
      const policy=await getContactPolicyForDeployment("vyva_b2c_checkin");
      if(!await reserveAlertCall(pool,c.key,phone,Date.now(),effectiveDailyCallLimit(policy)))return;
      const response=await fetch(base+"sip-trunk/outbound-call",{method:"POST",headers,redirect:"error",signal:AbortSignal.timeout(8000),
        body:JSON.stringify({agent_id:process.env.CHECKIN_TRUSTED_AGENT_ID,agent_phone_number_id:c.route.line,to_number:phone,async:true,
          conversation_initiation_client_data:{dynamic_variables:{preferred_language:language,appointment_id:token},
            conversation_config_override:{agent:{language}}}})});
      if(!response.ok)return;
      const result=await response.json();
      return result.success===true?result.conversation_id:undefined;
    });
}

export async function requestWeeklyCheckin(req:Request,res:Response){
  res.set("Cache-Control","no-store");
  if(req.get("origin")!=="https://vyva-demo.mokadigital.chatgpt.site"||!req.is("application/json"))return res.sendStatus(403);
  const p=schedule(req.body);
  if(!p)return res.sendStatus(400);
  const c=active();
  if(!c)return res.sendStatus(503);
  try{
    const phone=req.body.phone;
    if("proche" in p && p.proche){
      const contact=p.proche;
      for(const leg of contact.canal==="les_deux"?["whatsapp","phone"]:[contact.canal==="appel"?"phone":"whatsapp"]){
        if(!await alertReady(c,contact.numero,p.language,leg))return res.sendStatus(422);
      }
    }
    if(!await eligibility(c)(phone,nextDue(p,Date.now()),false,0,p.language,p.channel))return res.sendStatus(409);
    const templates=await graph(c,c.route.accountId+"/message_templates?name="+inviteName+"&fields=name,status,language,category,components");
    if(templates.data?.filter(t=>readyInvite(t,p.language)).length!==1)return res.sendStatus(503);
    const status=await invite(pool,c.key,c.route,phone,p,async(body:object)=>{
      const result=await graph(c,c.route.phoneId+"/messages",body);
      return result.messages?.[0]?.id;
    });
    if(status==="busy")return res.sendStatus(429);
    return res.status(202).json({status});
  }catch{
    return res.sendStatus(503);
  }
}
