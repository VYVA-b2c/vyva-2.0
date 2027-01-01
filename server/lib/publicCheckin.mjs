import { keepSchedule, trialUnavailable, activateTrial, reserve, trialVoice, settle } from "./consumerTrial.mjs";
import {appointmentCredential} from "./checkinCredential.mjs";
import {propose,hasWriterConsent} from "../memory/memoryWriter.mjs";

import {recent,approach,recordMood} from "./checkinMood.mjs";
import {firstName,trustedContact,afterCall,acknowledgeAlert,disposition} from "./trustedCheckin.mjs";
import {resolve,ownerProof} from "../memory/core/checkin.mjs";
import {enabled,choices,eligible,beforeCall} from "../memory/checkinFacts.mjs";
import {createCipheriv,createDecipheriv,randomBytes,createHmac,randomUUID} from "node:crypto";
import {hash,agent,callBody} from "./privateAppointment.mjs";

export const purpose="vyva_b2c_checkin_weekly_v1";
const copy={
  "es": [
    "Confirmo llamadas automáticas semanales en español",
    "lun mar mié jue vie sáb dom",
    "Reintentos sin respuesta",
    "Sin reintentos",
    "Llamadas semanales activadas. Primera llamada",
    "Para cancelar, envía STOP VYVA.",
    "Llamadas VYVA canceladas.",
    "Llamadas no activadas. Revisa tus preferencias."
  ],
  "fr": [
    "Je confirme les appels automatiques hebdomadaires en français",
    "lun mar mer jeu ven sam dim",
    "Rappels sans réponse",
    "Sans rappel",
    "Appels hebdomadaires activés. Premier appel",
    "Pour arrêter, envoyez STOP VYVA.",
    "Appels VYVA arrêtés.",
    "Appels non activés. Vérifiez vos préférences."
  ],
  "en": [
    "I confirm weekly automated calls in English",
    "Mon Tue Wed Thu Fri Sat Sun",
    "Retries if unanswered",
    "No retries",
    "Weekly calls activated. First call",
    "Send STOP VYVA to cancel.",
    "VYVA calls cancelled.",
    "Calls not activated. Check your preferences."
  ],
  "de": [
    "Ich bestätige wöchentliche automatische Anrufe auf Deutsch",
    "Mo Di Mi Do Fr Sa So",
    "Wiederholungen bei Nichterreichen",
    "Keine Wiederholungen",
    "Wöchentliche Anrufe aktiviert. Erster Anruf",
    "Zum Beenden STOP VYVA senden.",
    "VYVA-Anrufe beendet.",
    "Anrufe nicht aktiviert. Bitte Einstellungen prüfen."
  ],
  "pt": [
    "Confirmo chamadas automáticas semanais em português",
    "seg ter qua qui sex sáb dom",
    "Novas tentativas se não atender",
    "Sem novas tentativas",
    "Chamadas semanais ativadas. Primeira chamada",
    "Para cancelar, envie STOP VYVA.",
    "Chamadas VYVA canceladas.",
    "Chamadas não ativadas. Verifique as preferências."
  ]
};
const messages={
  "fr": [
    "Je confirme les messages WhatsApp hebdomadaires en français",
    "Appel uniquement sur demande"
  ],
  "es": [
    "Confirmo mensajes semanales de WhatsApp en español",
    "Llamada solo a petición"
  ],
  "de": [
    "Ich bestätige wöchentliche WhatsApp-Nachrichten auf Deutsch",
    "Anruf nur auf Wunsch"
  ],
  "en": [
    "I confirm weekly WhatsApp messages in English",
    "Call only on request"
  ],
  "pt": [
    "Confirmo mensagens semanais de WhatsApp em português",
    "Chamada apenas a pedido"
  ]
};
const labels={
 fr:["Ça va bien","Appelez-moi","Premier message WhatsApp","Messages arrêtés.","Messages non activés."],
 es:["Estoy bien","Llámame","Primer mensaje de WhatsApp","Mensajes cancelados.","Mensajes no activados."],
 de:["Mir geht es gut","Rufen Sie mich an","Erste WhatsApp-Nachricht","Nachrichten abbestellt.","Nachrichten nicht aktiviert."],
 pt:["Estou bem","Ligue-me","Primeira mensagem de WhatsApp","Mensagens canceladas.","Mensagens não ativadas."],
 en:["I’m doing well","Call me","First WhatsApp message","Messages stopped.","Messages not activated."]
};
export const templateName="vyva_scheduled_checkin_utility_v2";
export const locale=language=>language==="pt"?"pt_PT":language;
export function isUtility(t,language){
 const buttons=t?.components?.find(c=>c.type==="BUTTONS")?.buttons;
 return t?.name===templateName&&t.status==="APPROVED"&&t.category==="UTILITY"&&t.language===locale(language)
   &&buttons?.length===2&&buttons.every((b,i)=>b.type==="QUICK_REPLY"&&b.text===labels[language][i]);
}
const clock=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Paris",dateStyle:"short",timeStyle:"short"});
import { weeklyDue, localDay, validZone, legacyZone } from "./scheduleZone.mjs";
export const nextDue = weeklyDue;
export function parseRequest(m){
  if(m.type!=="text"||!checkinMarket(m.from))return;
  const parts=m.text.trim().split(/\r?\n/);
  const tag=parts.pop(),[title,when,retry,line]=parts;
  const form=enabled()&&parts.length===4?choices(line):undefined;
  if(parts.length!==3&&!form)return;
  if(form?.mood&&process.env.CHECKIN_MOOD_ENABLED!=="true")return;
  const fields=form?{form}:{};
  const wa=Object.keys(messages).find(l=>title==="VYVA · "+messages[l][0]);
  const language=wa||Object.keys(copy).find(l=>title==="VYVA · "+copy[l][0]);
  if(wa&&form)return;
  if(!language||!tag||tag!=="#"+hash(m.from+"|"+parts.join("\n")).slice(0,16))return;
  const [labels,time,tz,...rest]=when.split(" · ");
  if(rest.length||tz!=="Paris"||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))return;
  const days=labels.split(", ").map(v=>copy[language][1].split(" ").indexOf(v)+1);
  if(days.includes(0)||new Set(days).size!==days.length)return;
  if(wa)return retry===messages[wa][1]?{days,time,language,retries:0,delay:0,channel:"whatsapp"}:undefined;
  if(retry===copy[language][3])return {...fields,days,time,language,retries:0,delay:0};
  const prefix=copy[language][2]+": ";
  if(!retry.startsWith(prefix))return;
  const match=/^([1-4]) x (10|15|30) min$/.exec(retry.slice(prefix.length));
  if(!match)return;
  return {...fields,days,time,language,retries:+match[1],delay:+match[2]};
}

// A signed Meta message from the number itself is the consent record.
// Never take a destination from the text. Keep raw numbers out of the log.
function identity(key,phone){
  const recipient=createHmac("sha256",key).update(purpose+phone).digest("hex");
  return {recipient,id:recipient.slice(0,32).replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/,"$1-$2-$3-$4-$5")};
}
// One counter per recipient across all trusted-contact schedules, without storing the phone.
export async function reserveAlertCall(db,key,phone,now,limit){
  if(!Number.isSafeInteger(limit)||limit<1)return false;
  const {id,recipient}=identity(key,"trusted-voice/"+phone);
  const day=clock.format(now).slice(0,10);
  const r=await db.query(`insert into communications_log(id,channel,recipient,purpose,status,metadata)
    values ($1,'voice',$2,$3,'accepted',jsonb_build_object('day',$4::text,'count',1))
    on conflict(id) do update set metadata=jsonb_build_object('day',$4::text,'count',
      case when communications_log.metadata->>'day'=$4 then (communications_log.metadata->>'count')::int+1 else 1 end)
    where communications_log.purpose=$3 and communications_log.recipient=$2 and
      (communications_log.metadata->>'day'<$4 or (communications_log.metadata->>'day'=$4 and
        (communications_log.metadata->>'count')::int<$5)) returning id`,
    [id,recipient,"vyva_b2c_trusted_voice_daily",day,limit]);
  return r.rows.length===1;
}
export function protect(key,phone){
  const iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",Buffer.from(key,"hex"),iv);
  return Buffer.concat([iv,cipher.update(phone,"utf8"),cipher.final(),cipher.getAuthTag()]).toString("base64");
}
export function reveal(key,value){
  const data=Buffer.from(value,"base64"),dec=createDecipheriv("aes-256-gcm",Buffer.from(key,"hex"),data.subarray(0,12));
  dec.setAuthTag(data.subarray(-16));
  return Buffer.concat([dec.update(data.subarray(12,-16)),dec.final()]).toString();
}
// Claim a reply independently of enrolment. A replay may recover a failed
// acknowledgement, but must never recreate a schedule or undo STOP.
async function acknowledge(db,id,m,reply){
  const receipt=hash(m.id);
  const claim=await db.query(`update communications_log set metadata=metadata||jsonb_build_object('ackAt',now())
    where id=$1 and purpose=$2 and metadata->>'receipt'=$3 and not (metadata ? 'ackSent')
      and (not (metadata ? 'ackAt') or (metadata->>'ackAt')::timestamptz < now()-interval '30 seconds')
    returning metadata`,[id,purpose,receipt]);
  const p=claim.rows[0]?.metadata;
  if(!p)return;
  const words=copy[p.language]||copy.es;
  const wa=p.channel==="whatsapp"?labels[p.language]:null;
  let body=wa?wa[3]:words[6];
  if(p.phase==="active"){
    const first=new Intl.DateTimeFormat(p.language,{timeZone:p.timeZone??legacyZone,dateStyle:"full",timeStyle:"short"}).format(p.due);
    body=(wa?wa[2]:words[4])+" · "+first+" ("+(p.timeZone||"Paris")+"). "+words[5];
  }
  try{await reply(m.from,body)}
  catch(error){
    await db.query("update communications_log set metadata=metadata-'ackAt' where id=$1 and metadata->>'receipt'=$2",[id,receipt]);
    throw error;
  }
  await db.query("update communications_log set metadata=metadata||jsonb_build_object('ackSent',true) where id=$1 and metadata->>'receipt'=$2",[id,receipt]);
}
export function checkinMarket(phone){
  if(typeof phone!=="string")return;
  if(/^\+33[1-9]\d{8}$/.test(phone))return "FR";
  if(/^\+34[6789]\d{8}$/.test(phone))return "ES";
}
function matchesRoute(route,phone){
  const country=checkinMarket(phone);
  return !!country && country===(route.country??"ES");
}
export async function receive(db,key,route,m,allowed,reply,now=Date.now()){
  if(m.type==="button"&&m.payload?.startsWith("weekly:trusted:")){
    await acknowledgeAlert(db,purpose,key,route,m,reveal);
    return true;
  }
  if(m.type==="button"&&m.payload?.startsWith("weekly:")){
    if(matchesRoute(route,m.from))await decideInvite(db,key,route,m,allowed,reply,now);
    return true;
  }
  const stamp=Date.parse(m.receivedAt),stop=m.type==="text"&&/^(stop|baja|arrêt|arreter|cancelar|annuler)( vyva)?[.!]?$/i.test(m.text.trim());
  const request=m.type==="text"&&m.text.startsWith("VYVA · ");
  const button=m.type==="button"&&m.replyTo&&Object.values(labels).some(l=>l.slice(0,2).includes(m.text));
  const pause=enabled()&&m.type==="text"&&/^PAUSE MEMORY VYVA$/i.test(m.text.trim());
  const withdraw=enabled()&&m.type==="text"&&/^FORGET VYVA$/i.test(m.text.trim());
  if(!stop&&!button&&!request&&!withdraw&&!pause)return false;

  if(!checkinMarket(m.from)||(!stop&&!pause&&!withdraw&&!matchesRoute(route,m.from)))return false;
  const {id,recipient}=identity(key,m.from);
  if(!Number.isFinite(stamp)||stamp>now+60000)return request;
  if(button){
    const row=await db.query(`select metadata from communications_log where id=$1 and purpose=$2 and metadata->>'phase'='active'
      and metadata->>'channel'='whatsapp' and metadata->>'messageId'=$3`,[id,purpose,m.replyTo]);
    const p=row.rows[0]?.metadata;
    if(!p||!p.consent||p.sender!==route.phoneId||p.line!==route.line)return false;
    const [well,call]=labels[p.language];
    if(stamp<p.messageDue||stamp>=p.due||now>=p.due||now-stamp>3600000)return true;
    if(m.text!==well&&m.text!==call)return true;
    const patch=m.text===call?{callbackAt:now,requested:true}:{well:true};
    await db.query(`update communications_log set metadata=metadata||$4::jsonb where id=$1 and purpose=$2
      and metadata->>'phase'='active' and metadata->>'messageId'=$3 and metadata->>'requested'='false'`,
      [id,purpose,m.replyTo,JSON.stringify(patch)]);
    return true;
  }
  if(pause){
    await db.query(`update communications_log set metadata=metadata||jsonb_build_object('memoryPaused',true,'moodFresh',false,'stamp',$4::bigint)
      where id=$1 and purpose=$2 and recipient=$3 and (metadata->>'stamp')::bigint<=$4`,[id,purpose,recipient,stamp]);
    return true;
  }
  if(withdraw){
    await db.query(`update communications_log set metadata=(metadata-'ideaCodes'-'moodData'-'moodDone'-'moodFresh'-'mood')||jsonb_build_object('memory',false,'forget',true,'stamp',$4::bigint)
      where id=$1 and purpose=$2 and recipient=$3 and (metadata->>'stamp')::bigint<=$4`,[id,purpose,recipient,stamp]);
    return true;
  }
  if(stop){
    await db.query(`insert into communications_log(id,channel,recipient,purpose,status,metadata)
      values ($1,'whatsapp',$2,$3,'accepted',jsonb_build_object('phase','stopped','stamp',$4::bigint,'receipt',$5::text,'language','es'))
      on conflict(id) do update set metadata=excluded.metadata||jsonb_build_object('channel',communications_log.metadata->>'channel','language',communications_log.metadata->>'language') || case when communications_log.metadata->>'memory'='true' or communications_log.metadata->>'forget'='true' then '{"forget":true}'::jsonb else '{}'::jsonb end
      where communications_log.purpose=$3 and communications_log.recipient=$2 and
        ((communications_log.metadata->>'stamp')::bigint<$4 or
         ((communications_log.metadata->>'stamp')::bigint=$4 and communications_log.metadata->>'phase'='active'))`,
      [id,recipient,purpose,stamp,hash(m.id)]);
    const specific=/ vyva[.!]?$/i.test(m.text);
    if(specific&&stamp>now-86400000)await acknowledge(db,id,m,reply);
    return specific;
  }
  if(now-stamp>3600000)return true;
  const prior=await db.query("select metadata->>'phase' as phase,metadata->>'trial' as trial,metadata->>'receipt' as receipt,(metadata->>'stamp')::bigint as stamp from communications_log where id=$1 and purpose=$2",[id,purpose]);
  if(Number(prior.rows[0]?.stamp)>=stamp){
    if(prior.rows[0]?.receipt===hash(m.id))await acknowledge(db,id,m,reply);
    return true;
  }
  const p=parseRequest(m);
  if(!p){
    await reply(m.from,"VYVA · Vérifiez le numéro et renvoyez le message sans modification. / Comprueba el número y envía el mensaje sin cambios.");
    return true;
  }
  if(process.env.B2C_PUBLIC_TRIAL==="true" && prior.rows[0]?.phase==="active" && !prior.rows[0].trial){
    await reply(m.from,keepSchedule[p.language]);
    return true;
  }
  const due=nextDue(p,now);
  if(!await allowed(m.from,due,false,0,p.language,p.channel,p.timeZone)){
    await reply(m.from,p.channel==="whatsapp"?labels[p.language][4]:copy[p.language][7]);
    return true;
  }
  const {form,...plan}=p;
  let proof;
  if(form?.memory){
    try{
      const owner=await resolve(async(sql,args)=>(await db.query(sql,args)).rows,m.from,recipient);
      proof=ownerProof(owner,recipient);
    }catch{ /* no identity proof means form-only calls */ }
  }
  const trial=await activateTrial(db,m.from,due);
  if(!trial){await reply(m.from,trialUnavailable[p.language]);return true;}
  const data={...plan,...trial,...(proof?{ownerProof:proof}:{}),...(form?{choices:protect(key,JSON.stringify(form)),memory:form.memory,mood:form.mood===true&&process.env.CHECKIN_MOOD_ENABLED==='true'}:{}),stamp,due,line:route.line,sender:route.phoneId,phase:"active",receipt:hash(m.id),consent:true,number:protect(key,m.from),attempt:0};
  await db.query(`insert into communications_log(id,channel,recipient,purpose,status,metadata)
    values ($1,'whatsapp',$2,$3,'accepted',$4::jsonb)
    on conflict(id) do update set metadata=excluded.metadata ||
      case when communications_log.metadata->>'forget'='true' or
        (communications_log.metadata->>'memory'='true' and excluded.metadata->>'memory' is distinct from 'true')
        then '{"forget":true}'::jsonb else '{}'::jsonb end ||
      jsonb_build_object('lastDate',communications_log.metadata->>'lastDate','count',communications_log.metadata->'count')
    where communications_log.purpose=$3 and communications_log.recipient=$2 and
      (excluded.metadata->>'trial' is null or communications_log.metadata->>'phase' is distinct from 'active'
       or communications_log.metadata->>'trial'=excluded.metadata->>'trial') and
      (communications_log.metadata->>'stamp')::bigint < $5 returning id`,[id,recipient,purpose,JSON.stringify(data),stamp]);
  await acknowledge(db,id,m,reply);
  return true;
}

export async function dispatch(db,key,route,allowed,send,now=Date.now(),sendMessage=undefined,memory=async(_input)=>({})){
  const rows=await db.query(`select id,metadata from communications_log where purpose=$1 and metadata->>'phase'='active'
    and ((metadata->>'due')::bigint <= $2 or (metadata->>'callbackAt')::bigint <= $2) order by (metadata->>'due')::bigint desc`,[purpose,now]);
  const queue=rows.rows.slice();
  let errors=0;
  async function worker(){
    while(queue.length){
      const {id,metadata:p}=queue.shift();
      try{
        const phone=reveal(key,p.number);
        if(!matchesRoute(route,phone)||identity(key,phone).id!==id||p.line!==route.line||p.sender!==route.phoneId||!p.consent||!["es","fr","en","de","pt"].includes(p.language))continue;
        if(p.channel&&!["phone","whatsapp"].includes(p.channel))continue;
        const wa=p.channel==="whatsapp";
        const callback=wa&&p.callbackAt>0&&p.callbackAt<=now;
        const message=wa&&!callback;
        const at=callback?p.callbackAt:p.due;
        const date=localDay(at,p.timeZone),count=p.lastDate===date?Number(p.count):0;
        const fresh=()=>Math.max(Date.now(),now)-at<120000;
        const go=fresh()&&await allowed(phone,at,p.attempt>0,count,p.language,message?"whatsapp":"phone",p.timeZone)&&fresh();
        const appointment=randomUUID(),patch=callback?{callbackAt:null}:{due:nextDue(p,now),attempt:0};
        if(message){
          Object.assign(patch,{callbackAt:null,messageId:null,messageDue:p.due,requested:false,well:false,messageOutcome:go?"sending":"skipped"});
          const result=await db.query(`update communications_log set metadata=metadata||$4::jsonb where id=$1 and purpose=$2
            and (metadata-'ackSent'-'ackAt')=($3::jsonb-'ackSent'-'ackAt') returning id`,[id,purpose,JSON.stringify(p),JSON.stringify(patch)]);
          if(!go||!result.rows.length||!fresh())continue;
          if(!await reserve(db,p,phone,"check:"+appointment))continue;
          const messageId=await sendMessage(phone,p.language);
          if(!messageId)throw Error("Missing message receipt");
          await db.query(`update communications_log set metadata=metadata||jsonb_build_object('messageId',$4::text,'messageOutcome','sent')
            where id=$1 and purpose=$2 and metadata->>'receipt'=$3 and metadata->>'messageDue'=$5 and metadata->>'messageOutcome'='sending'`,
            [id,purpose,p.receipt,messageId,String(at)]);
          continue;
        }
        if(go)Object.assign(patch,{call:appointment,lastDate:date,count:count+1,attempted:p.attempt,claim:at,outcome:"claimed",conversation:null});
        if(go&&process.env.CHECKIN_VOICE_CHANGES_ENABLED==="true")Object.assign(patch,{requests:[],toolStarted:now,pauseUntil:null});
        if(go&&p.mood)patch.moodFresh=false;
        const claimed=await db.query(`update communications_log set metadata=metadata||$4::jsonb where id=$1 and purpose=$2
          and (metadata-'ackSent'-'ackAt')=($3::jsonb-'ackSent'-'ackAt') returning id`,[id,purpose,JSON.stringify(p),JSON.stringify(patch)]);
        if(!claimed.rows.length)continue;
        // A callback and the next check-in can fall in the same scheduler tick.
        // Reload after the callback claim so STOP or a replacement wins.
        try{
          if(!go||!fresh())continue;
          // Advance before sending. A timeout is ambiguous and must never redial.
        let form;
        if(enabled()&&p.choices){
          try{form={...JSON.parse(reveal(key,p.choices)),memory:p.memory===true&&!p.memoryPaused&&!p.forget}}catch{}
        }
        if(form?.memory)form.previous=p.ideaCodes||[];
        const variables=await beforeCall(form,p.language,()=>memory({id,phone,purpose,receipt:p.receipt,call:appointment}));
        if(enabled()||p.trusted){
          if(enabled()&&process.env.CHECKIN_MOOD_ENABLED==="true"&&p.mood&&!p.memoryPaused)variables.call_approach=approach(recent(p,key,now),p.moodFresh,now);
          const current=await db.query("update communications_log set metadata=metadata||jsonb_build_object('ideaCodes',$7::jsonb) where id=$1 and purpose=$2 and metadata->>'phase'='active' and metadata->>'call'=$3 and metadata->>'receipt'=$4 and (metadata->>'memory') is not distinct from $5 and (metadata->>'memoryPaused') is not distinct from $6 returning id",[id,purpose,appointment,p.receipt,p.memory==null?null:String(p.memory),p.memoryPaused==null?null:String(p.memoryPaused),JSON.stringify(form?.memory&&variables.today_ideas!=='none'?JSON.parse(variables.today_ideas).map(x=>x.code):[])]);
          if(!current.rows.length||!fresh())continue;
        }
        const body=callBody({route,phone,id:appointment,variables},p.language);
        const credential=appointmentCredential(appointment);
        if(credential)Object.assign(body.conversation_initiation_client_data.dynamic_variables,{secret__checkin_auth:credential});
        const contact=p.trusted?JSON.parse(reveal(key,p.trusted)):null;
        Object.assign(body.conversation_initiation_client_data.dynamic_variables,{
          call_purpose:"checkin",alert_reason:"none",
          participant_first_name:firstName(contact?.participant_first_name??form?.preferred_name),
          trusted_contact_first_name:firstName(contact?.nom)
        });
        if(!await trialVoice(db,p,phone,appointment,agent,undefined,body.conversation_initiation_client_data)||!fresh())continue;
        const result=await send(body);
          if(result?.success!==true||!result.conversation_id)throw Error("Unconfirmed");
          await db.query(`update communications_log set metadata=metadata||jsonb_build_object('conversation',$3::text,'outcome','dispatched')
            where id=$1 and metadata->>'call'=$2 and metadata->>'outcome'='claimed'`,[id,appointment,result.conversation_id]);
          }finally{
          if(callback&&p.due<=now){
            const current=await db.query(`select id,metadata from communications_log where id=$1 and purpose=$2
              and metadata->>'phase'='active' and metadata->>'receipt'=$3 and metadata->>'due'=$4
              and metadata->>'callbackAt' is null`,[id,purpose,p.receipt,String(p.due)]);
            if(current.rows.length)queue.push(current.rows[0]);
          }
        }
      }catch{errors++}
    }
  }
  await Promise.all(Array.from({length:Math.min(8,queue.length)},worker));
  if(errors)throw Error("Check-in dispatch incomplete");
}
export async function finish(db,key,route,event,now=Date.now(),reconciling=false){
  const d=event?.data,fail=event?.type==="call_initiation_failure",sip=d?.metadata?.body,call=d?.metadata?.phone_call;
  if(d?.conversation_initiation_client_data?.dynamic_variables?.call_purpose==="trusted_contact_alert")return;
  if(d?.agent_id!==agent||!d.conversation_id)return;
  if(fail?(d.metadata?.type!=="sip"||sip?.from_number!=="+"+route.digits):
    (event.type!=="post_call_transcription"||call?.direction!=="outbound"||call.agent_number!=="+"+route.digits||!["done","failed"].includes(d.status)))return;
  const phone=fail?sip.to_number:call.external_number;
  if(typeof phone!=="string")return;
  const {id}=identity(key,phone);
  const r=await db.query(`select metadata from communications_log where id=$1 and purpose=$2 and metadata->>'phase'='active' and metadata->>'outcome'='dispatched' and metadata->>'conversation'=$3`,[id,purpose,d.conversation_id]);
  const p=r.rows[0]?.metadata;
  if(!p||(!fail&&d.conversation_initiation_client_data?.dynamic_variables?.appointment_id!==p.call))return;
  if(p.sender!==route.phoneId||p.line!==route.line)return;
  const contact=p.trusted?JSON.parse(reveal(key,p.trusted)):null;
  await settle(db,p,fail?0:d.metadata?.call_duration_secs);
  const patch=afterCall(p,fail?{status:"failed",failure_reason:d.failure_reason}:d,contact,now);
  // Reconciliation can see a completed call before the analysis webhook arrives.
  if(reconciling && patch.disposition==="unknown" && d.status==="done" && !d.analysis?.data_collection_results?.checkin_disposition && now-p.claim<600000)return;
  await db.query(`update communications_log set metadata=metadata||
    case when metadata->>'changedCall'=$2 then jsonb_build_object('outcome',$3::jsonb->'outcome') else $3::jsonb end
    where id=$1 and metadata->>'call'=$2 and metadata->>'conversation'=$4 and metadata->>'outcome'='dispatched' and metadata->>'phase'='active'`,[id,p.call,JSON.stringify(patch),d.conversation_id]);
}
// Called only after signature validation. Reconciliation may have finished first.
export async function remember(db,key,route,event,memory,transport=undefined,readMood=undefined){
  if(!enabled()||event?.type!=="post_call_transcription")return;
  const d=event.data,call=d?.metadata?.phone_call,phone=call?.external_number;
  if(!d||d.conversation_initiation_client_data?.dynamic_variables?.call_purpose==="trusted_contact_alert"||disposition(d)==="missed")return;
  if(d?.agent_id!==agent||typeof phone!=="string"||call.direction!=="outbound"||call.agent_number!=="+"+route.digits||!d.conversation_id)return;
  const {id}=identity(key,phone);
  const {rows:[row]}=await db.query("select metadata from communications_log where id=$1 and purpose=$2 and metadata->>'conversation'=$3",[id,purpose,d.conversation_id]);
  const p=row?.metadata;
  if(!p||p.memoryPaused||p.forget||p.phase!=="active"||p.memoryDone===d.conversation_id||p.call!==d.conversation_initiation_client_data?.dynamic_variables?.appointment_id||p.sender!==route.phoneId||p.line!==route.line)return;
  const facts=eligible(d);
  if(!facts||!p.consent||p.outcome!=="done")return;
  const conversation=d.conversation_id;
  if(p.mood&&process.env.CHECKIN_MOOD_ENABLED==="true"&&!readMood){
    // Only signed, eligible calls can enter reconciliation. No transcript or score here.
    await db.query("update communications_log set metadata=metadata||jsonb_build_object('tonePending',$2::text) where id=$1 and metadata->>'conversation'=$2 and metadata->>'mood'='true' and metadata->>'phase'='active' and metadata->>'moodDone' is distinct from $2",[id,conversation]).catch(()=>undefined);
  }
  if(p.mood&&readMood)await recordMood(db,key,id,conversation,readMood).catch(()=>{});
  if(!p.memory)return;
  const ctx={id,phone,purpose,call:p.call,receipt:p.receipt,conversation};
  const claim=await db.query("update communications_log set metadata=metadata||jsonb_build_object('writerClaim',$3::text) where id=$1 and metadata->>'call'=$2 and metadata->>'conversation'=$3 and metadata->>'memory'='true' and metadata->>'phase'='active' and metadata->>'writerClaim' is distinct from $3 returning id",[id,p.call,conversation]);
  if(!claim.rows.length)return;
  const codes=p.ideaCodes||[];
  let update={facts:[],writerFailed:true,discussed:codes.slice(0,1)};
  if(process.env.CHECKIN_MEMORY_WRITER_ENABLED==="true"&&p.choices){
    const form=JSON.parse(reveal(key,p.choices));
    if(hasWriterConsent(form)&&(await memory({...ctx,facts:[],authorizeOnly:true}))?.authorized){
      update=await propose({turns:d.transcript,codes,language:p.language,ownName:form.preferred_name,avoid:form.avoid_topics},transport)??update;
    }
  }
  await memory({...ctx,...update});
}

// Public onboarding never trusts a destination or schedule supplied in a reply.
// Only a signed button from the recipient, bound to the latest invitation, can activate it.
export const inviteName="vyva_weekly_confirm_v1";
const invitePurpose="vyva_b2c_weekly_invite_v1";
const languages={
  fr:["appel téléphonique","message WhatsApp","Confirmer","Annuler"],
  es:["llamada telefónica","mensaje de WhatsApp","Confirmar","Cancelar"],
  en:["phone call","WhatsApp message","Confirm","Cancel"],
  de:["Telefonanruf","WhatsApp-Nachricht","Bestätigen","Abbrechen"],
  pt:["chamada telefónica","mensagem WhatsApp","Confirmar","Cancelar"]
};
export function schedule(input){
  if(!input||input.consent!==true||typeof input.phone!=="string"||!checkinMarket(input.phone))return;
  const {channel,language,days,time,retries,delay}=input;
  if(typeof language!=="string"||!Object.hasOwn(languages,language)||!["phone","whatsapp"].includes(channel))return;
  if(!Array.isArray(days)||!days.length||days.length>7||days.some(d=>!Number.isInteger(d)||d<1||d>7)||new Set(days).size!==days.length)return;
  if(typeof time!=="string"||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))return;
  if(!Number.isInteger(retries)||retries<0||retries>4||channel==="whatsapp"&&retries!==0)return;
  if(retries?![10,15,30].includes(delay):delay!==0)return;
  const proche=trustedContact(input);
  if(input.proche!==undefined&&!proche)return;
  if(input.timeZone!==undefined&&!validZone(input.timeZone))return;
  const extra={...(proche?{proche}:{}),...(input.timeZone?{timeZone:input.timeZone}:{})};
  if(input.form!==undefined){
    if(channel!=="phone"||!enabled())return;
    const form=choices("VYVA2 "+JSON.stringify(input.form));
    if(!form||(form.mood&&process.env.CHECKIN_MOOD_ENABLED!=="true"))return;
    return {...extra,channel,language,days:[...days].sort(),time,retries,delay,form};
  }
  return {...extra,channel,language,days:[...days].sort(),time,retries,delay};
}
// The original Utility wording explicitly says Paris. Never reuse it for another zone.
export const inviteFor = zone => !zone || zone===legacyZone ? inviteName : "vyva_weekly_local_v1";
export function readyInvite(t,lang,zone=legacyZone,route){
  if(t?.name!==inviteFor(zone)||t.language!==locale(lang)||t.status!=="APPROVED")return false;
  // Meta classified only this French sender's Portuguese confirmation as Marketing.
  if(t.category!=="UTILITY"){
    if(t.category!=="MARKETING" || t.id!=="1181993971366648" ||
       route?.country!=="FR" || route.accountId!=="1851759699426948" ||
       route.phoneId!=="1496194196912976" || lang!=="pt" || t.language!=="pt_PT" ||
       zone===legacyZone || !validZone(zone) || t.name!=="vyva_weekly_local_v1" ||
       !Array.isArray(t.components) || t.components.length!==2 ||
       t.components.find(x=>x?.type==="BODY")?.text!=="Pediu uma sessão semanal da VYVA por {{1}}, nos dias {{2}} às {{3}}. Confirme para ativar o plano.")return false;
  }
  if(zone!==legacyZone){
    const body=t.components?.find(x=>x.type==="BODY")?.text;
    if(!body||/par[ií]s/i.test(body)||body.match(/{{\d+}}/g)?.join()!=="{{1}},{{2}},{{3}}")return false;
  }
  const b=t.components?.find(x=>x.type==="BUTTONS")?.buttons;
  return b?.length===2&&b.every((x,i)=>x.type==="QUICK_REPLY"&&x.text===languages[lang][2+i]);
}
function invitationId(key,phone){return identity(key,"invite/"+phone).id}
export function inviteBody(phone,p,nonce){
  const alertCopy={fr:"contact de confiance",es:"contacto de confianza",en:"trusted contact",de:"Vertrauensperson",pt:"contacto de confiança"};
  const contact=p.proche?" · "+alertCopy[p.language]+" •••• "+p.proche.numero.slice(-4):"";
  const optIn={fr:" avec notes IA sur la conversation",en:" with AI conversation notes",es:" con notas de conversación por IA",de:" mit KI-Gesprächsnotizen",pt:" com notas da conversa por IA"};
  const tone={fr:" avec adaptation du ton sur 30 jours",en:" with tone adaptation for 30 days",es:" con adaptación del tono durante 30 días",de:" mit Tonanpassung für 30 Tage",pt:" com adaptação do tom por 30 dias"};
  const label=languages[p.language][p.channel==="phone"?0:1]+(p.form?.memory&&p.form?.ai_memory?optIn[p.language]:"")+(p.form?.mood?tone[p.language]:"")+contact;
  const days=p.days.map(n=>copy[p.language][1].split(" ")[n-1]).join(", ");
  return {messaging_product:"whatsapp",to:phone.slice(1),type:"template",template:{
    name:inviteFor(p.timeZone),language:{code:locale(p.language)},components:[
      {type:"body",parameters:[label,days,inviteFor(p.timeZone)===inviteName?p.time:p.time+" ("+p.timeZone+")"].map(text=>({type:"text",text}))},
      ...["yes","no"].map((choice,i)=>({type:"button",sub_type:"quick_reply",index:String(i),
        parameters:[{type:"payload",payload:"weekly:"+nonce+":"+choice}]}))
    ]}};
}
export async function invite(db,key,route,phone,p,send,now=Date.now()){
  if(!matchesRoute(route,phone))throw Error('Check-in market mismatch');
  const id=invitationId(key,phone),{recipient}=identity(key,phone);
  const nonce=randomUUID(),fingerprint=createHmac("sha256",key).update(JSON.stringify({...p,guestProof:undefined})).digest("hex");
  const pending={nonce,fingerprint,created:now,expires:now+86400000,phase:"sending",sealed:protect(key,JSON.stringify(p)),sender:route.phoneId};
  const claim=await db.query(`insert into communications_log(id,channel,recipient,purpose,status,metadata)
    values ($1,'whatsapp',$2,$3,'accepted',$4::jsonb)
    on conflict(id) do update set metadata=excluded.metadata
    where communications_log.purpose=$3 and communications_log.recipient=$2 and
      (communications_log.metadata->>'created')::bigint<=$5 returning id`,
    [id,recipient,invitePurpose,JSON.stringify(pending),now-60000]);
  if(!claim.rows.length){
    const row=await db.query("select metadata from communications_log where id=$1 and purpose=$2",[id,invitePurpose]);
    const old=row.rows[0]?.metadata;
    return old?.phase==="pending"&&old.fingerprint===fingerprint?(p.guestProof?"alreadyPending":"pending"):"busy";
  }
  const receipt=await send(inviteBody(phone,p,nonce));
  if(!receipt?.startsWith("wamid."))throw Error("Missing confirmation receipt");
  const saved=await db.query(`update communications_log set metadata=metadata||jsonb_build_object('phase','pending','parent',$4::text)
    where id=$1 and purpose=$2 and metadata->>'nonce'=$3 returning id`,[id,invitePurpose,nonce,receipt]);
  if(!saved.rows.length)throw Error("Superseded invitation");
  return "pending";
}
async function decideInvite(db,key,route,m,allowed,reply,now){
  const {id,recipient}=identity(key,m.from),pendingId=invitationId(key,m.from);
  const result=await db.query("select metadata from communications_log where id=$1 and purpose=$2 and recipient=$3",[pendingId,invitePurpose,recipient]);
  const v=result.rows[0]?.metadata,stamp=Date.parse(m.receivedAt);
  if(!v||v.sender!==route.phoneId||!v.parent||v.parent!==m.replyTo||now>=v.expires||
    !Number.isFinite(stamp)||stamp<v.created-1000||stamp>now+60000||stamp>=v.expires)return;
  const receipt=hash(m.id);
  if(v.phase!=="pending"){
    if(v.decision===receipt)await acknowledge(db,id,m,reply);
    return;
  }
  const {form,proche,...p}=JSON.parse(reveal(key,v.sealed)),yes=m.payload==="weekly:"+v.nonce+":yes";
  if(!yes&&m.payload!=="weekly:"+v.nonce+":no")return;
  if(m.text!==languages[p.language][yes?2:3])return;
  if(!yes){
    await db.query(`update communications_log set metadata=(metadata-'sealed')||'{"phase":"cancelled"}'::jsonb
      where id=$1 and purpose=$2 and metadata=$3::jsonb`,[pendingId,invitePurpose,JSON.stringify(v)]);
    return;
  }
  const due=nextDue(p,now);
  if(!await allowed(m.from,due,false,0,p.language,p.channel,p.timeZone)){
    await reply(m.from,p.channel==="whatsapp"?labels[p.language][4]:copy[p.language][7]);
    return;
  }
  let proof;
  if(form?.memory){
    try{
      const owner=await resolve(async(sql,args)=>(await db.query(sql,args)).rows,m.from,recipient);
      proof=ownerProof(owner,recipient);
    }catch{ /* no identity proof means form-only calls */ }
  }
  if(process.env.B2C_PUBLIC_TRIAL==="true"){
    const current=await db.query(`select metadata#>>'{subscriber,binding}' as binding from communications_log
      where id=$1 and purpose=$2 and metadata->>'phase'='active' and metadata->>'trial' is null`,[id,purpose]);
    if(current.rows.length && (!p.subscriber || current.rows[0].binding!==p.subscriber.binding)){
      await reply(m.from,keepSchedule[p.language]);
      return;
    }
  }
  const trial=await activateTrial(db,m.from,due,p.subscriber);
  if(!trial){await reply(m.from,trialUnavailable[p.language]);return;}
  const data={...p,...trial,...(proche?{trusted:protect(key,JSON.stringify(proche))}:{}),...(proof?{ownerProof:proof}:{}),...(form?{choices:protect(key,JSON.stringify(form)),memory:form.memory,mood:form.mood===true&&process.env.CHECKIN_MOOD_ENABLED==='true'}:{}),stamp,due,line:route.line,sender:route.phoneId,phase:"active",receipt:receipt,consent:true,number:protect(key,m.from),attempt:0};

  // Consume the invitation and update the schedule atomically. An intervening STOP wins.
  await db.query(`with decision as (
    update communications_log set metadata=(metadata-'sealed')||jsonb_build_object('phase','confirmed','decision',$4::text)
    where id=$1 and purpose=$2 and metadata=$3::jsonb and (metadata->>'expires')::bigint>$10 returning id)
    insert into communications_log(id,channel,recipient,purpose,status,metadata)
    select $5,'whatsapp',$6,$7,'accepted',$8::jsonb from decision
    on conflict(id) do update set metadata=excluded.metadata ||
      case when communications_log.metadata->>'forget'='true' or
        (communications_log.metadata->>'memory'='true' and excluded.metadata->>'memory' is distinct from 'true')
        then '{"forget":true}'::jsonb else '{}'::jsonb end ||
      jsonb_build_object('lastDate',communications_log.metadata->>'lastDate','count',communications_log.metadata->'count')
    where communications_log.purpose=$7 and communications_log.recipient=$6 and
      ($11::boolean = false or communications_log.metadata->>'phase' is distinct from 'active'
        or communications_log.metadata->>'trial' is not null
        or communications_log.metadata#>>'{subscriber,binding}'=excluded.metadata#>>'{subscriber,binding}') and
      (communications_log.metadata->>'stamp')::bigint < $9`,
    [pendingId,invitePurpose,JSON.stringify(v),receipt,id,recipient,purpose,JSON.stringify(data),Math.floor(v.created/1000)*1000,Math.max(now,Date.now()),process.env.B2C_PUBLIC_TRIAL==="true"]);
  await acknowledge(db,id,m,reply);
}
