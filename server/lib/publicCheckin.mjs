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
const clock=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Paris",dateStyle:"short",timeStyle:"short"});
export function nextDue(p,now){
  const first=Date.parse(clock.format(now).slice(0,10)+"T12:00Z");
  for(let i=0;i<8;i++){
    const date=new Date(first+i*86400000);
    if(!p.days.includes(date.getUTCDay()||7))continue;
    const local=date.toISOString().slice(0,10)+" "+p.time;
    // Paris repeats 02:xx in autumn. Use only its first occurrence.
    // In spring the missing hour moves forward by the DST gap.
    const iso=local.replace(" ","T")+":00";
    const summer=Date.parse(iso+"+02:00");
    const at=clock.format(summer)===local?summer:Date.parse(iso+"+01:00");
    if(at>now)return at;
  }
  throw Error("Invalid schedule");
}
export function parseRequest(m){
  if(m.type!=="text"||!/^\+34[6789]\d{8}$/.test(m.from))return;
  const [title,when,retry,tag,...extra]=m.text.trim().split(/\r?\n/);
  const language=Object.keys(copy).find(l=>title==="VYVA · "+copy[l][0]);
  if(!language||extra.length||!tag||tag!=="#"+hash(m.from+"|"+[title,when,retry].join("\n")).slice(0,16))return;
  const [labels,time,tz,...rest]=when.split(" · ");
  if(rest.length||tz!=="Paris"||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))return;
  const days=labels.split(", ").map(v=>copy[language][1].split(" ").indexOf(v)+1);
  if(days.includes(0)||new Set(days).size!==days.length)return;
  if(retry===copy[language][3])return {days,time,language,retries:0,delay:0};
  const prefix=copy[language][2]+": ";
  if(!retry.startsWith(prefix))return;
  const match=/^([1-4]) x (10|15|30) min$/.exec(retry.slice(prefix.length));
  if(!match)return;
  return {days,time,language,retries:+match[1],delay:+match[2]};
}

// A signed Meta message from the number itself is the consent record.
// Never take a destination from the text. Keep raw numbers out of the log.
function identity(key,phone){
  const recipient=createHmac("sha256",key).update(purpose+phone).digest("hex");
  return {recipient,id:recipient.slice(0,32).replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/,"$1-$2-$3-$4-$5")};
}
function protect(key,phone){
  const iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",Buffer.from(key,"hex"),iv);
  return Buffer.concat([iv,cipher.update(phone,"utf8"),cipher.final(),cipher.getAuthTag()]).toString("base64");
}
function reveal(key,value){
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
  let body=words[6];
  if(p.phase==="active"){
    const first=new Intl.DateTimeFormat(p.language,{timeZone:"Europe/Paris",dateStyle:"full",timeStyle:"short"}).format(p.due);
    body=words[4]+" · "+first+" (Paris). "+words[5];
  }
  try{await reply(m.from,body)}
  catch(error){
    await db.query("update communications_log set metadata=metadata-'ackAt' where id=$1 and metadata->>'receipt'=$2",[id,receipt]);
    throw error;
  }
  await db.query("update communications_log set metadata=metadata||jsonb_build_object('ackSent',true) where id=$1 and metadata->>'receipt'=$2",[id,receipt]);
}
export async function receive(db,key,route,m,allowed,reply,now=Date.now()){
  const stamp=Date.parse(m.receivedAt),stop=/^(stop|baja|arrêt|arreter|cancelar|annuler)( vyva)?[.!]?$/i.test(m.text.trim());
  const request=m.type==="text"&&m.text.startsWith("VYVA · ");
  if(!stop&&!request)return false;
  if(!/^\+34[6789]\d{8}$/.test(m.from))return false;
  const {id,recipient}=identity(key,m.from);
  if(!Number.isFinite(stamp)||stamp>now+60000)return request;
  if(stop){
    await db.query(`insert into communications_log(id,channel,recipient,purpose,status,metadata)
      values ($1,'whatsapp',$2,$3,'accepted',jsonb_build_object('phase','stopped','stamp',$4::bigint,'receipt',$5::text,'language','es'))
      on conflict(id) do update set metadata=excluded.metadata||jsonb_build_object('language',communications_log.metadata->>'language')
      where communications_log.purpose=$3 and communications_log.recipient=$2 and
        ((communications_log.metadata->>'stamp')::bigint<$4 or
         ((communications_log.metadata->>'stamp')::bigint=$4 and communications_log.metadata->>'phase'='active'))`,
      [id,recipient,purpose,stamp,hash(m.id)]);
    const specific=/ vyva[.!]?$/i.test(m.text);
    if(specific&&stamp>now-86400000)await acknowledge(db,id,m,reply);
    return specific;
  }
  if(now-stamp>3600000)return true;
  const prior=await db.query("select metadata->>'receipt' as receipt,(metadata->>'stamp')::bigint as stamp from communications_log where id=$1 and purpose=$2",[id,purpose]);
  if(Number(prior.rows[0]?.stamp)>=stamp){
    if(prior.rows[0]?.receipt===hash(m.id))await acknowledge(db,id,m,reply);
    return true;
  }
  const p=parseRequest(m);
  if(!p){
    await reply(m.from,"VYVA · Vérifiez le numéro et renvoyez le message sans modification. / Comprueba el número y envía el mensaje sin cambios.");
    return true;
  }
  const due=nextDue(p,now);
  if(!await allowed(m.from,due,false,0,p.language)){
    await reply(m.from,copy[p.language][7]);
    return true;
  }
  const data={...p,stamp,due,line:route.line,sender:route.phoneId,phase:"active",receipt:hash(m.id),consent:true,number:protect(key,m.from),attempt:0};
  await db.query(`insert into communications_log(id,channel,recipient,purpose,status,metadata)
    values ($1,'whatsapp',$2,$3,'accepted',$4::jsonb)
    on conflict(id) do update set metadata=excluded.metadata ||
      jsonb_build_object('lastDate',communications_log.metadata->>'lastDate','count',communications_log.metadata->'count')
    where communications_log.purpose=$3 and communications_log.recipient=$2 and
      (communications_log.metadata->>'stamp')::bigint < $5 returning id`,[id,recipient,purpose,JSON.stringify(data),stamp]);
  await acknowledge(db,id,m,reply);
  return true;
}

export async function dispatch(db,key,route,allowed,send,now=Date.now()){
  const rows=await db.query(`select id,metadata from communications_log where purpose=$1 and metadata->>'phase'='active'
    and (metadata->>'due')::bigint <= $2 order by (metadata->>'due')::bigint desc`,[purpose,now]);
  const queue=rows.rows.slice();
  let errors=0;
  async function worker(){
    while(queue.length){
      const {id,metadata:p}=queue.shift();
      try{
        const phone=reveal(key,p.number);
        if(identity(key,phone).id!==id||p.line!==route.line||p.sender!==route.phoneId||!p.consent||!["es","fr","en","de","pt"].includes(p.language))continue;
        const date=clock.format(p.due).slice(0,10),count=p.lastDate===date?Number(p.count):0;
        const fresh=()=>Math.max(Date.now(),now)-p.due<120000;
        const go=fresh()&&await allowed(phone,p.due,p.attempt>0,count,p.language)&&fresh();
        const appointment=randomUUID(),patch={due:nextDue(p,now),attempt:0};
        if(go)Object.assign(patch,{call:appointment,lastDate:date,count:count+1,attempted:p.attempt,claim:p.due,outcome:"claimed",conversation:null});
        const claimed=await db.query(`update communications_log set metadata=metadata||$4::jsonb where id=$1 and purpose=$2
          and (metadata-'ackSent'-'ackAt')=($3::jsonb-'ackSent'-'ackAt') returning id`,[id,purpose,JSON.stringify(p),JSON.stringify(patch)]);
        if(!go||!claimed.rows.length||!fresh())continue;
        // Advance before sending. A timeout is ambiguous and must never redial.
        const result=await send(callBody({route,phone,id:appointment},p.language));
        if(result?.success!==true||!result.conversation_id)throw Error("Unconfirmed");
        await db.query(`update communications_log set metadata=metadata||jsonb_build_object('conversation',$3::text,'outcome','dispatched')
          where id=$1 and metadata->>'call'=$2 and metadata->>'outcome'='claimed'`,[id,appointment,result.conversation_id]);
      }catch{errors++}
    }
  }
  await Promise.all(Array.from({length:Math.min(8,queue.length)},worker));
  if(errors)throw Error("Check-in dispatch incomplete");
}
export async function finish(db,key,route,event,now=Date.now()){
  const d=event?.data,fail=event?.type==="call_initiation_failure",sip=d?.metadata?.body,call=d?.metadata?.phone_call;
  if(d?.agent_id!==agent||!d.conversation_id)return;
  if(fail?(d.metadata?.type!=="sip"||sip?.from_number!=="+"+route.digits):
    (event.type!=="post_call_transcription"||call?.direction!=="outbound"||call.agent_number!=="+"+route.digits||!["done","failed"].includes(d.status)))return;
  const phone=fail?sip.to_number:call.external_number;
  if(typeof phone!=="string")return;
  const {id}=identity(key,phone);
  const r=await db.query(`select metadata from communications_log where id=$1 and purpose=$2 and metadata->>'phase'='active' and metadata->>'outcome'='dispatched' and metadata->>'conversation'=$3`,[id,purpose,d.conversation_id]);
  const p=r.rows[0]?.metadata;
  if(!p||(!fail&&d.conversation_initiation_client_data?.dynamic_variables?.appointment_id!==p.call))return;
  const patch={outcome:fail?"failed":d.status};
  const retry=now+p.delay*60000;
  const reason=String(d.failure_reason??d.metadata?.termination_reason??"").toLowerCase();
  if(patch.outcome==="failed"&&["busy","no-answer","no_answer","no answer","user busy","call not answered","callee did not answer"].includes(reason)&&p.attempted<p.retries&&retry<p.due)
    Object.assign(patch,{due:retry,attempt:p.attempted+1});
  await db.query("update communications_log set metadata=metadata||$3::jsonb where id=$1 and (metadata-'ackSent'-'ackAt')=($2::jsonb-'ackSent'-'ackAt')",[id,JSON.stringify(p),JSON.stringify(patch)]);
}
