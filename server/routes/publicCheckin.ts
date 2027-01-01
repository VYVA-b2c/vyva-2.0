import { guestReceipt, consumeLink } from "../lib/serviceLink.mjs";
import { acceptsBooking } from "../lib/bookingOrigin.mjs";
import {validName} from "../lib/medNotices.mjs";
import {protect} from "../lib/publicCheckin.mjs";
import {inboundMed} from "./publicMed.mjs";
import {inboundWellness} from "./publicWellness.mjs";
import {inboundBrain,finishBrain} from './publicBrain.mjs';
import {manage} from "../lib/manageCheckin.mjs";
import {purgeMood,collectTone} from "../lib/checkinMood.mjs";
import {alertWorkflowReady,alertBody,approved,alertTemplate,deliverAlerts,recordAlertDelivery} from "../lib/trustedCheckin.mjs";
import {effectiveDailyCallLimit} from "../../shared/contactPolicy.js";
import {reveal,reserveAlertCall} from "../lib/publicCheckin.mjs";
import {pool} from "../db.js";
import {marketSender, registeredSenders} from "../lib/brainCoachWhatsAppRoutes.js";
import {healthDeliveryStatuses,healthInboundMessages} from "../lib/vyvaHealthInbound.js";
import {routeFor,agent} from "../lib/privateAppointment.mjs";
import type {Request,Response} from "express";
import {checkinMarket,inviteFor,readyInvite,schedule,invite,nextDue,dispatch,finish,receive,purpose,remember,templateName,isUtility,locale} from "../lib/publicCheckin.mjs";
import {scheduledContactOptedOut,liveScheduledRelayKey} from "./vyvaHealthScheduledLive.js";
import {getContactPolicyForDeployment} from "../lib/contactPolicyStore.js";
import {outboundDecision} from "../lib/outboundDecision.js";
import {graph,isolatedLine} from "./privateAppointment.js";

function active(country:string|undefined){
  if(country!=="ES"&&country!=="FR")return;
  const env=process.env, key=env.B2C_CHECKIN_SCHEDULE_KEY;
  if(env.VERCEL_ENV!=="production"||!key||!/^[a-f0-9]{64}$/.test(key))return;
  const sender=marketSender(country);
  if(!sender||!env[sender.tokenEnv]||!env[sender.appSecretEnv])return;
  const route=routeFor(country==="FR"?"+33":"+34", {...env,PRIVATE_CHECKIN_MARKET:country},registeredSenders().filter(s=>s.id===sender.id));
  if(!route)return;
  return {key,route};
}
type Context=NonNullable<ReturnType<typeof active>>;
function contexts(){
  return [active("ES"),active("FR")].filter((c):c is Context=>!!c);
}
function companionLine(c:Context,key:string,language:string,check?:(info:unknown)=>boolean){
  if(c.route.country==="ES")return isolatedLine(c,key,language,check);
  const pin=process.env.PRIVATE_CHECKIN_FR_TRUNK_HASH ?? process.env.BRAIN_COACH_FR_TRUNK_HASH;
  return pin ? isolatedLine(c,key,language,check,pin) : Promise.resolve(false);
}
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
  return companionLine(c,apiKey,language,alertWorkflowReady);
}
function eligibility(c:Context){
  const checks=new Map<string,Promise<boolean>>();
  return async (phone:string,at:number,retry:boolean,count:number,language:string,channel="phone",timeZone="Europe/Paris")=>{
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
    const local_time=new Intl.DateTimeFormat("fr-FR",{timeZone,hour:"2-digit",minute:"2-digit"}).format(at);
    // Only the recipient's explicitly confirmed B2C schedule and selected
    // retries run at any hour. Keep the shared policy and daily limits intact.
    const scheduledPolicy={...policy,quietHoursStart:policy.quietHoursEnd};
    const requested_channel=channel==="whatsapp"?"whatsapp_outbound":"voice_outbound";
    if(outboundDecision({policy:scheduledPolicy,local_time,calls_today:count,purpose:retry?"checkin_retry":"checkin",requested_channel}).decided_channel!==requested_channel)return false;
    if(!checks.has(language))checks.set(language,companionLine(c,apiKey,language));
    if(!await checks.get(language))throw Error("Check-in voice route unavailable");
    return true;
  };
}

// Both Meta endpoints verify the raw signature before invoking this function.
export async function receiveCheckins(payload:unknown,secret:string,handled:Set<string>){
  await inboundMed(payload,secret,handled);
  await inboundWellness(payload,secret,handled);
  await inboundBrain(payload,secret,handled);
  for(const c of contexts()){
    if(secret!==process.env[c.route.appSecretEnv])continue;
    const allowed=eligibility(c);
    const reply=async(phone:string,body:string)=>{
      const response=await graph(c,c.route.phoneId+"/messages",{messaging_product:"whatsapp",to:phone.slice(1),type:"text",text:{body}});
      if(!response.messages?.[0]?.id)throw Error("Missing check-in receipt");
    };
    for(const m of healthInboundMessages(payload,c.route.phoneId,c.route.accountId)){
      if(await consumeLink(pool,c.route,m)){handled.add(m.id);continue;}
      if(await receive(pool,c.key,c.route,m,allowed,reply))handled.add(m.id);
    }
    for(const status of healthDeliveryStatuses(payload,c.route.phoneId,c.route.accountId)){
      await recordAlertDelivery(pool,purpose,c.key,c.route,reveal,status);
    }
  }
}
async function memory(input: Record<string, unknown>) {
  const { production } = await import("../memory/production.js");
  const store = await production();
  return store.checkin(input);
}

export async function finishCheckin(payload:unknown){
  await finishBrain(payload);
  for(const c of contexts()){
    await finish(pool,c.key,c.route,payload);
    if(process.env.CHECKIN_MEMORY_ENABLED==="true")
      await remember(pool,c.key,c.route,payload,memory).catch(() => undefined);
  }
}

export async function runCheckins(){
  const markets=contexts(),c=markets[0],apiKey=process.env.ELEVENLABS_API_KEY;
  if(!c||!apiKey||!process.env.CRON_SECRET)return;
  await purgeMood(pool,c.key).catch(()=>undefined);
  const headers={"xi-api-key":apiKey,"content-type":"application/json"};
  const base="https://api.elevenlabs.io/v1/convai/";
  for(const c of markets)await dispatch(pool,c.key,c.route,eligibility(c),async(body:unknown)=>{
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
  await collectTone(pool,c.key,agent,apiKey).catch(()=>undefined);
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
      if(data.conversation_id===id&&data.agent_id===agent)for(const market of markets)await finish(pool,market.key,market.route,{type:"post_call_transcription",data},Date.now(),true);
    }
  }));
  for(const c of markets)await deliverAlerts(pool,purpose,c.key,c.route,reveal,
    async(phone:string,language:string,leg:string)=>{
      if(!await alertReady(c,phone,language,leg,true))return false;
      if(leg==="whatsapp")return true;
      const policy=await getContactPolicyForDeployment("vyva_b2c_checkin");
      return reserveAlertCall(pool,c.key,phone,Date.now(),effectiveDailyCallLimit(policy));
    },
    async(phone:string,language:string,leg:string,token:string,contact:Parameters<typeof alertBody>[4])=>{
      if(leg==="whatsapp"){
        const result=await graph(c,c.route.phoneId+"/messages",{
          messaging_product:"whatsapp",to:phone.slice(1),type:"template",
          template:{name:alertTemplate,language:{code:locale(language)},components:[
            {type:"button",sub_type:"quick_reply",index:"0",parameters:[{type:"payload",payload:"weekly:trusted:"+token}]}
          ]}
        }).then(response=>response?.messages?.[0]?.id).catch((error:unknown)=>{
          if(error instanceof Error&&"metaStatus" in error&&typeof error.metaStatus==="number"&&
            error.metaStatus>=400&&error.metaStatus<500&&error.metaStatus!==408)return {rejected:true};
          throw error;
        });
        return result;
      }
      const response=await fetch(base+"sip-trunk/outbound-call",{method:"POST",headers,redirect:"error",signal:AbortSignal.timeout(8000),
        body:JSON.stringify(alertBody(c.route,phone,language,token,contact))});
      if(!response.ok)return;
      const result:unknown=await response.json();
      if(!result||typeof result!=="object"||!("success" in result)||result.success!==true)return;
      if("conversation_id" in result&&typeof result.conversation_id==="string"&&result.conversation_id.trim())
        return result.conversation_id;
    });
}

export async function voiceChange(header:string|undefined,body:unknown){
 const c=contexts()[0];
 if(!c)return {error:"Unavailable"};
 return manage(pool,c.key,header,body);
}
export async function requestWeeklyCheckin(req:Request,res:Response){
  res.set("Cache-Control","no-store");
  if (!acceptsBooking(req, res)) return res.sendStatus(403);
  const p=schedule(req.body);
  const name=req.body?.trialOfferName;
  if(name!==undefined && (!validName(name)||res.locals?.accountBooking))return res.sendStatus(400);
  if(!p)return res.sendStatus(400);
  const receipt=guestReceipt(req,res,p);
  Reflect.deleteProperty(p,"subscriber");
  if(res.locals?.accountBooking?.subscriber) Object.assign(p,{subscriber:res.locals.accountBooking.subscriber});
  const c=active(checkinMarket(req.body.phone));
  if(!c)return res.sendStatus(503);
  try{
    const phone=req.body.phone;
    if(name!==undefined) Object.assign(p,{trialOffers:true,sealedFirstName:protect(c.key,name)});
    if("proche" in p && p.proche){
      const contact=p.proche;
      for(const leg of contact.canal==="les_deux"?["whatsapp","phone"]:[contact.canal==="appel"?"phone":"whatsapp"]){
        if(!await alertReady(c,contact.numero,p.language,leg))return res.sendStatus(422);
      }
    }
    if(!await eligibility(c)(phone,nextDue(p,Date.now()),false,0,p.language,p.channel,p.timeZone))return res.sendStatus(409);
    const templates=await graph(c,c.route.accountId+"/message_templates?name="+inviteFor(p.timeZone)+"&fields=name,status,language,category,components");
    if(templates.data?.filter(t=>readyInvite(t,p.language,p.timeZone,c.route)).length!==1)return res.sendStatus(503);
    const status=await invite(pool,c.key,c.route,phone,p,async(body:object)=>{
      const result=await graph(c,c.route.phoneId+"/messages",body);
      return result.messages?.[0]?.id;
    });
    if(status==="busy")return res.sendStatus(429);
    return res.status(202).json(status==="alreadyPending"?{status:"pending"}:{status,...receipt});
  }catch{
    return res.sendStatus(503);
  }
}
