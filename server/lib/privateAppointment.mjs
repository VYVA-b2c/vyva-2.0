import { createHash, timingSafeEqual } from "node:crypto";

export const purpose="vyva_private_checkin_once_v1";
export const hash=value=>createHash("sha256").update(value).digest("hex");
export const agent="agent_1701mac6v9ezew4anvyf6ftya8pd";
export const templateName="vyva_checkin_confirmation_v1";
export const translations={
  fr:{body:"Vous avez demandé un appel amical VYVA le {{1}} à {{2}} (heure de Paris). Confirmez ce rendez-vous pour recevoir l’appel. Sans confirmation, aucun appel ne sera passé.",buttons:["Confirmer","Annuler"]},
  es:{body:"Has solicitado una llamada de VYVA el {{1}} a las {{2}} (hora de París). Confirma la cita para recibir la llamada. Sin confirmación, no te llamaremos.",buttons:["Confirmar","Cancelar"]}
};
const routes=[
  {country:"ES",prefix:"+34",language:"es",digits:"34856634176",line:"phnum_2701m7tm3c8heb6rbfykgrs4yfr7",tokenEnv:"META_VYVA_HEALTH_ACCESS_TOKEN"},
  {country:"FR",prefix:"+33",language:"fr",digits:"33189480212",line:"phnum_8701macz8x03e6785p04ryk14kpf",tokenEnv:"META_VYVA_FRANCE_ACCESS_TOKEN"}
];
export function routeFor(phone,env,senders){
  const matches=routes.filter(r=>phone?.startsWith(r.prefix));
  if(matches.length!==1)return null;
  const r=matches[0];
  if(env.PRIVATE_CHECKIN_MARKET!==r.country || !Array.isArray(senders)||senders.length!==1)return null;
  const sender=senders[0];
  if(!sender?.accountId||!sender.phoneId||sender.tokenEnv!==r.tokenEnv)return null;
  if(r.country==="ES" && (sender.accountId!=="1154439700568227"||sender.phoneId!=="1415540394986232"))return null;
  if(r.country==="FR" && (env.PRIVATE_CHECKIN_FR_ENABLED!=="1"||sender.phoneId!==env.PRIVATE_CHECKIN_FR_PHONE_ID||sender.accountId!==env.PRIVATE_CHECKIN_FR_ACCOUNT_ID))return null;
  return {...r,phoneId:sender.phoneId,accountId:sender.accountId,appSecretEnv:sender.appSecretEnv};
}
export function config(env,senders,now=Date.now(),receiptOnly=false){
  const {PRIVATE_CHECKIN_PHONE:phone,PRIVATE_CHECKIN_INVITE_HASH:invite,PRIVATE_CHECKIN_EXPIRES:until}=env;
  const end=Date.parse(until);
  if(env.VERCEL_ENV!=="production"||env.PRIVATE_CHECKIN_ENABLED!=="1"||
    !/^\+3[34]\d{9}$/.test(phone)||!/^[a-f0-9]{64}$/.test(invite)||!(end>now-(receiptOnly?86400000:0)&&end<=now+7*86400000))return null;
  const route=routeFor(phone,env,senders);
  if(!route)return null;
  const digest=hash(purpose+":"+invite);
  return {phone,invite,end,route,id:[digest.slice(0,8),digest.slice(8,12),digest.slice(12,16),digest.slice(16,20),digest.slice(20,32)].join("-"),
    recipient:hash(purpose+":"+invite+":"+phone)};
}

export function selection(data,c,now=Date.now()){
  if(!c||data?.consent!==true||data.phone!==c.phone||data.country!==c.route.country||
     typeof data.invite!=="string"||!/^[a-f0-9]{64}$/.test(data.invite)||
     !timingSafeEqual(Buffer.from(hash(data.invite)),Buffer.from(c.invite)))return null;
  const {due,jours,heure}=data,language=data.language??c.route.language;
  if(typeof language!=="string"||!["es","fr"].includes(language)||!Number.isSafeInteger(due)||due%60000||due<=now+60000||due>=c.end||
     typeof jours!=="string"||!/^[1-7](,[1-7]){0,6}$/.test(jours))return null;
  const local=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Paris",dateStyle:"short",timeStyle:"short"}).format(due);
  const day=new Date(local.slice(0,10)+"T12:00Z").getUTCDay()||7;
  if(!jours.split(",").includes(String(day))||local.slice(-5)!==heure)return null;
  return {language,due,jours,heure};
}
export function templateOK(data,lang){
  const matches=data?.filter(t=>t.name===templateName&&t.language===lang);
  const t=matches?.[0],copy=translations[lang];
  const b=t?.components?.find(x=>x.type==="BUTTONS")?.buttons;
  return !!copy&&matches?.length===1&&t.status==="APPROVED"&&t.category==="UTILITY"&&
    t.components?.find(x=>x.type==="BODY")?.text===copy.body&&b?.length===2&&
    b.every((x,i)=>x.type==="QUICK_REPLY"&&x.text===copy.buttons[i]);
}
export function voiceReady(info,language){
  return info?.agent_id===agent&&info.platform_settings?.overrides?.conversation_config_override?.agent?.language===true&&
    (info.conversation_config?.agent?.language===language||!!info.conversation_config?.language_presets?.[language]);
}
export function callBody(c,language){
  return {agent_id:agent,agent_phone_number_id:c.route.line,to_number:c.phone,async:true,
    conversation_initiation_client_data:{dynamic_variables:{preferred_language:language,appointment_id:c.id,...(process.env.CHECKIN_MEMORY_ENABLED==="true"?{preferred_name:"none",topics:"none",other_topic:"none",style:"none",avoid_topics:"none",profile_summary:"none",last_call:"none",memories:"none",today_ideas:"none",call_approach:"usual",...c.variables}:{})},
      conversation_config_override:{agent:{language}}}};
}
export function invitation(c,{due,language}) {
  const local=options=>new Intl.DateTimeFormat(language,{...options,timeZone:"Europe/Paris"}).format(due);
  return {messaging_product:"whatsapp",to:c.phone.slice(1),type:"template",
    template:{name:templateName,language:{code:language},components:[
      {type:"body",parameters:[local({day:"numeric",month:"long",year:"numeric"}),local({hour:"2-digit",minute:"2-digit"})].map(text=>({type:"text",text}))},
      ...["yes","no"].map((choice,i)=>({type:"button",sub_type:"quick_reply",index:String(i),
        parameters:[{type:"payload",payload:"vyva-once:"+c.id+":"+choice}]}))
    ]}};
}
// Only called after the existing Meta signature verification.
export function replies(payload,c) {
  const decisions=[];
  if(!c || payload?.object!=="whatsapp_business_account")return decisions;
  for(const entry of payload.entry??[])if(entry.id===c.route.accountId)
    for(const change of entry.changes??[]){
      const value=change.value;
      if(change.field!=="messages" || value?.metadata?.phone_number_id!==c.route.phoneId)continue;
      for(const m of value.messages??[]){
        if(m.from!==c.phone.slice(1) || m.type!=="button" || !m.context?.id?.startsWith("wamid.") ||
           !m.id?.startsWith("wamid."))continue;
        for(const [language,copy] of Object.entries(translations))for(const [index,choice] of ["yes","no"].entries()){
          const label=copy.buttons[index];
          if(m.button?.text===label && m.button.payload==="vyva-once:"+c.id+":"+choice)
            decisions.push({language,message:m.id,parent:m.context.id,state:choice==="yes"?"confirmed":"cancelled"});
        }
      }
    }
  return decisions;
}

// A deterministic primary key blocks duplicate invitations. State stays separate
// from transport status, which delivery receipts may change independently.
export async function reserve(db,c,preferences){
  const r=await db.query(`insert into communications_log(id,channel,recipient,purpose,status,metadata)
    values ($1,'whatsapp',$2,$3,'pending',$4::jsonb) on conflict (id) do nothing returning id`,
    [c.id,c.recipient,purpose,JSON.stringify({...preferences,country:c.route.country,line:c.route.line,expires:c.end,sender:c.route.phoneId,phase:"sending",consent:true})]);
  return r.rows.length===1;
}
export async function sent(db,c,message){
  if(!message?.startsWith("wamid."))throw Error("unconfirmed");
  const r=await db.query(`update communications_log set provider_message_id=$4,sent_at=now(),status='accepted',
     metadata=metadata||'{"phase":"waiting"}'::jsonb where id=$1 and recipient=$2 and purpose=$3
     and metadata->>'phase'='sending' returning id`,[c.id,c.recipient,purpose,message]);
  if(!r.rows.length)throw Error("lost reservation");
}
export async function decide(db,c,d){
  // The signed webhook returns 503 on this transient race so Meta can retry.
  // Read before the update so a concurrently saved receipt cannot hide the race.
  const pending=await db.query(`select id from communications_log where id=$1 and recipient=$2
    and purpose=$3 and provider_message_id is null and metadata->>'phase'='sending'
    and (metadata->>'due')::bigint > extract(epoch from clock_timestamp())*1000`,
    [c.id,c.recipient,purpose]);
  if(pending.rows.length)throw Error("Awaiting WhatsApp receipt");
  const result=await db.query(`update communications_log set metadata=metadata||
    jsonb_build_object('phase',$5::text,'reply',$6::text,'decisionAt',now())
    where id=$1 and recipient=$2 and purpose=$3 and provider_message_id=$4 and metadata->>'language'=$8 and metadata->>'sender'=$9
    and (metadata->>'phase'='waiting' or ($5='cancelled' and metadata->>'phase'='confirmed'))
    and (metadata->>'expires')::bigint=$7 and (metadata->>'due')::bigint < $7
    and (metadata->>'due')::bigint > extract(epoch from clock_timestamp())*1000 returning id`,
    [c.id,c.recipient,purpose,d.parent,d.state,d.message,c.end,d.language,c.route.phoneId]);
  return result.rows.length===1;
}
export async function dueNow(db,c,language=null){
  const where=`where id=$1 and recipient=$2 and purpose=$3 and metadata->>'phase'='confirmed'
    and metadata->>'sender'=$4 and metadata->>'language' in ('es','fr') and metadata->>'line'=$6 and ($7::text is null or metadata->>'language'=$7) and metadata->'consent'='true'::jsonb
    and (metadata->>'expires')::bigint=$5 and $5 > extract(epoch from clock_timestamp())*1000
    and extract(epoch from clock_timestamp())*1000 - (metadata->>'due')::bigint between 0 and 59999`;
  const r=await db.query(language?
    `update communications_log set metadata=metadata||jsonb_build_object('phase','claimed','claimedAt',now()) ${where} returning id`:
    `select metadata->>'language' as language from communications_log ${where}`,[c.id,c.recipient,purpose,c.route.phoneId,c.end,c.route.line,language]);
  return language?r.rows.length===1:r.rows[0]?.language;
}

export function separateTrunk(rows,c,approvedHash) {
  if(!Array.isArray(rows)||!approvedHash)return false;
  const candidates=rows.filter(x=>x.phone_number_id===c.route.line || x.phone_number?.replace(/\D/g,"")===c.route.digits);
  if(candidates.length!==1||candidates[0].phone_number_id!==c.route.line)return false;
  const source=candidates[0];
  const protectedLines=rows.filter(x=>x.phone_number?.replace(/\D/g,"").endsWith("4672"));
  const user=source?.outbound_trunk?.username;
  return source?.phone_number?.replace(/\D/g,"")===c.route.digits && source.supports_outbound===true &&
    source.outbound_trunk?.has_auth_credentials===true && source.provider==="sip_trunk" && !!user && !!source.outbound_trunk.address &&
    hash(source.outbound_trunk.address+"|"+user)===approvedHash &&
    protectedLines.length===1 && !!protectedLines[0].outbound_trunk?.username &&
    user.toLowerCase()!==protectedLines[0].outbound_trunk.username.toLowerCase();
}

export async function finishCall(db,c,payload){
  const d=payload?.data,call=d?.metadata?.phone_call;
  if(c && payload?.type==="call_initiation_failure"){
    const sip=d?.metadata?.body;
    if(d?.agent_id!==agent || d.metadata?.type!=="sip" || sip?.to_number!==c.phone ||
      sip.from_number!=="+"+c.route.digits || typeof d.conversation_id!=="string" || !d.conversation_id)return false;
    const failed=await db.query(`update communications_log set metadata=metadata||
      jsonb_build_object('phase','failed','finishedAt',now())
      where id=$1 and recipient=$2 and purpose=$3 and metadata->>'line'=$4
      and metadata->>'phase'='dispatched' and metadata->>'conversation'=$5`,
      [c.id,c.recipient,purpose,c.route.line,d.conversation_id]);
    return failed.rowCount===1||failed.affectedRows===1;
  }
  if(!c||payload?.type!=="post_call_transcription"||d?.agent_id!==agent||
    d?.conversation_initiation_client_data?.dynamic_variables?.appointment_id!==c.id||
    call?.direction!=="outbound"||call.external_number!==c.phone||
    call.agent_number?.replace(/\D/g,"")!==c.route.digits||!d.conversation_id||
    !["done","failed"].includes(d.status))return false;
  const result=await db.query(`update communications_log set metadata=metadata||
    jsonb_build_object('phase',$4::text,'conversation',$5::text,'finishedAt',now())
    where id=$1 and recipient=$2 and purpose=$3 and metadata->>'line'=$6
    and metadata->>'phase' in ('claimed','dispatched')
    and (metadata->>'conversation' is null or metadata->>'conversation'=$5)`,
    [c.id,c.recipient,purpose,d.status,d.conversation_id,c.route.line]);
  return result.rowCount===1||result.affectedRows===1;
}
