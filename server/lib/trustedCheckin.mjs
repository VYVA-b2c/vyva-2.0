import {agent} from "./privateAppointment.mjs";
import {randomUUID} from "node:crypto";

export function firstName(value){
  if(typeof value!=="string")return "none";
  const first=value.normalize("NFC").trim().split(/\s+/)[0];
  return /^[\p{L}][\p{L}\p{M}'’.-]{0,59}$/u.test(first)?first:"none";
}

// Build from an allowlist. Never merge Check-in memory variables into an alert.
export function alertBody(route,phone,language,token,contact){
  const dynamic_variables={
    call_purpose:"trusted_contact_alert",
    alert_reason:contact.quand==="demande"?"user_request":"missed_calls",
    participant_first_name:firstName(contact.participant_first_name),
    trusted_contact_first_name:firstName(contact.nom),
    preferred_language:language,appointment_id:token
  };
  return {agent_id:agent,agent_phone_number_id:route.line,to_number:phone,async:true,
    conversation_initiation_client_data:{dynamic_variables,conversation_config_override:{agent:{language}}}};
}

const thresholds = new Map([["un",1],["deux",2],["trois",3],["demande",0]]);
export function trustedContact(input) {
  const c=input.proche;
  if(input.channel!=="phone" || !c || c.autorisation!=="oui" || c.accord!=="oui" ||
    typeof c.nom!=="string" || !c.nom.trim() || c.nom.length>100 ||
    typeof c.numero!=="string" || !/^\+[1-9]\d{7,14}$/.test(c.numero) || c.numero===input.phone ||
    !thresholds.has(c.quand) || !["appel","whatsapp","les_deux"].includes(c.canal)) return;
  return {participant_first_name:firstName(c.participant_first_name),nom:c.nom.trim(),lien:typeof c.lien==="string"?c.lien.slice(0,80):"",
    numero:c.numero,quand:c.quand,canal:c.canal,autorisation:"oui",accord:"oui"};
}

export function disposition(d) {
  const result=d.analysis?.data_collection_results?.checkin_disposition?.value;
  const reason=String(d.failure_reason??d.metadata?.termination_reason??"").trim().toLowerCase();
  const missed=["busy","no-answer","no_answer","no answer","user busy","call not answered","callee did not answer","voicemail","voicemail detected","voicemail_detection"].includes(reason);
  if(result==="participant_confirmed")return missed || d.status!=="done"?"unknown":"answered";
  if(result==="voicemail" || missed)return "missed";
  return "unknown";
}

export function afterCall(p,d,contact,now) {
  const patch={outcome:d.status};
  if(p.channel==="whatsapp" || p.changedCall===p.call)return patch;
  const result=disposition(d);
  patch.disposition=result;
  const requested=d.analysis?.data_collection_results?.trusted_contact_requested?.value===true;
  if(result==="answered"){
    Object.assign(patch,{misses:0,alert:null,attempt:0});
    if(!requested || contact?.quand!=="demande")return patch;
  }else if(result==="missed"){
    const retry=now+p.delay*60000;
    if(p.attempted<p.retries && retry<p.due)Object.assign(patch,{due:retry,attempt:p.attempted+1});
    patch.misses=(p.misses||0)+1;
    if(patch.misses!==thresholds.get(contact?.quand))return patch;
  }else return patch;
  patch.alert={token:randomUUID(),at:now,stage:contact.canal==="appel"?"phone":"whatsapp"};
  return patch;
}

export const alertTemplate="vyva_trusted_checkin_v1";
export const ackLabels={es:"Recibido",fr:"Bien reçu",en:"Received",pt:"Recebido",de:"Verstanden"};
export function approved(t,language,locale){
  const buttons=t?.components?.find(c=>c.type==="BUTTONS")?.buttons;
  return t?.name===alertTemplate && t.category==="UTILITY" && t.status==="APPROVED" &&
    t.language===locale && buttons?.length===1 && buttons[0].type==="QUICK_REPLY" &&
    buttons[0].text===ackLabels[language];
}

export async function acknowledgeAlert(db,purpose,key,route,m,reveal){
  const token=m.payload.slice("weekly:trusted:".length);
  if(!m.replyTo || !/^[a-f0-9-]{36}$/.test(token))return;
  const {rows}=await db.query(`select id,metadata from communications_log where purpose=$1
    and metadata->>'phase'='active' and metadata->'alert'->>'token'=$2
    and metadata->'alert'->>'message'=$3`,[purpose,token,m.replyTo]);
  for(const {id,metadata:p} of rows){
    if(p.sender!==route.phoneId || p.line!==route.line || m.text!==ackLabels[p.language] ||
       JSON.parse(reveal(key,p.trusted)).numero!==m.from)continue;
    await db.query(`update communications_log set metadata=metadata-'alert'
      where id=$1 and purpose=$2 and metadata->'alert'=$3::jsonb`,[id,purpose,JSON.stringify(p.alert)]);
  }
}

// One durable claim per leg. Ambiguous provider timeouts never trigger redial.
export async function deliverAlerts(db,purpose,key,route,reveal,ready,send,clock=Date.now){
  const {rows}=await db.query(`select id,metadata from communications_log where purpose=$1
    and metadata->>'phase'='active' and metadata->'alert'->>'stage' in ('phone','whatsapp')
    and (metadata->'alert'->>'at')::bigint between $2 and $3
    order by metadata->'alert'->>'at' limit 100`,[purpose,clock()-120000,clock()]);
  for(const {id,metadata:p} of rows){
    if(!p.trusted || !p.consent || p.channel!=="phone" || p.line!==route.line || p.sender!==route.phoneId)continue;
    const c=trustedContact({channel:p.channel,phone:reveal(key,p.number),proche:JSON.parse(reveal(key,p.trusted))});
    const a=p.alert;
    if(!c)continue;
    try{
      if(!(await ready(c.numero,p.language,a.stage)) || clock()-a.at>120000)continue;
    }catch{continue}
    const claim={...a,stage:"claimed",leg:a.stage};
    const set=async(old,value)=>db.query(`update communications_log set metadata=jsonb_set(metadata,'{alert}',$4::jsonb)
      where id=$1 and purpose=$2 and metadata->>'phase'='active' and metadata->'alert'=$3::jsonb
      and metadata->>'receipt'=$5 returning id`,[id,purpose,JSON.stringify(old),JSON.stringify(value),p.receipt]);
    if(!(await set(a,claim)).rows.length)continue;
    try{
      const message=await send(c.numero,p.language,a.stage,a.token,c);
      if(!message)throw Error("No receipt");
      const fallback=c.canal==="les_deux" && a.stage==="whatsapp";
      await set(claim,{...claim,stage:fallback?"phone":"sent",message,at:clock()+300000});
    }catch{await set(claim,{...claim,stage:"unconfirmed"})}
  }
}
