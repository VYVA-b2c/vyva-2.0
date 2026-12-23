import { createHash, timingSafeEqual } from "node:crypto";

export const templateName = "vyva_checkin_confirmation_v1";
export const templateText = "Vous avez demandé un appel amical VYVA le {{1}} à {{2}} (heure de Paris). Confirmez ce rendez-vous pour recevoir l’appel. Sans confirmation, aucun appel ne sera passé.";
export const purpose = "vyva_private_checkin_once_v1";
export const hash = value => createHash("sha256").update(value).digest("hex");
export const pinned = {accountId:"1154439700568227",phoneId:"1415540394986232",digits:"34856634176"};
export function config(env,now=Date.now()) {
  const {PRIVATE_CHECKIN_PHONE:phone,PRIVATE_CHECKIN_INVITE_HASH:invite,PRIVATE_CHECKIN_EXPIRES:until}=env;
  const end=Date.parse(until);
  if(env.VERCEL_ENV!=="production" || env.PRIVATE_CHECKIN_ENABLED!=="1" ||
     !/^\+34\d{9}$/.test(phone) || !/^[a-f0-9]{64}$/.test(invite) ||
     !(end>now && end<=now+7*86400000)) return null;
  const digest=hash(purpose+":"+invite);
  return {phone,invite,end,id:[digest.slice(0,8),digest.slice(8,12),digest.slice(12,16),digest.slice(16,20),digest.slice(20,32)].join("-"),
    recipient:hash(purpose+":"+invite+":"+phone)};
}

export function validate(data,c,now=Date.now()) {
  if(!c || data?.consent!==true || data.language!=="fr" || data.phone!==c.phone ||
    !/^[a-f0-9]{64}$/.test(data.invite) || typeof data.invite!=="string" ||
    !timingSafeEqual(Buffer.from(hash(data.invite)),Buffer.from(c.invite))) return false;
  const due=data.due;
  return Number.isSafeInteger(due) && due%60000===0 && due>now+60000 && due<c.end;
}
export function templateOK(data) {
  return data?.some(t=>{
    const b=t.components?.find(x=>x.type==="BUTTONS")?.buttons;
    return t.name===templateName && t.status==="APPROVED" && t.category==="UTILITY" && t.language==="fr" &&
      t.components?.find(x=>x.type==="BODY")?.text===templateText &&
      b?.length===2 && b.every((x,i)=>x.type==="QUICK_REPLY" && x.text===["Confirmer","Annuler"][i]);
  })===true;
}
export function invitation(c,due) {
  const local=options=>new Intl.DateTimeFormat("fr-FR",{...options,timeZone:"Europe/Paris"}).format(due);
  return {messaging_product:"whatsapp",to:c.phone.slice(1),type:"template",
    template:{name:templateName,language:{code:"fr"},components:[
      {type:"body",parameters:[local({day:"numeric",month:"long",year:"numeric"}),local({hour:"2-digit",minute:"2-digit"})].map(text=>({type:"text",text}))},
      ...["yes","no"].map((choice,i)=>({type:"button",sub_type:"quick_reply",index:String(i),
        parameters:[{type:"payload",payload:"vyva-once:"+c.id+":"+choice}]}))
    ]}};
}
// Only called after the existing Meta signature verification.
export function replies(payload,c) {
  const decisions=[];
  if(!c || payload?.object!=="whatsapp_business_account")return decisions;
  for(const entry of payload.entry??[])if(entry.id===pinned.accountId)
    for(const change of entry.changes??[]){
      const value=change.value;
      if(change.field!=="messages" || value?.metadata?.phone_number_id!==pinned.phoneId)continue;
      for(const m of value.messages??[]){
        if(m.from!==c.phone.slice(1) || m.type!=="button" || !m.context?.id?.startsWith("wamid.") ||
           !m.id?.startsWith("wamid."))continue;
        for(const [choice,label] of [["yes","Confirmer"],["no","Annuler"]]){
          if(m.button?.text===label && m.button.payload==="vyva-once:"+c.id+":"+choice)
            decisions.push({message:m.id,parent:m.context.id,state:choice==="yes"?"confirmed":"cancelled"});
        }
      }
    }
  return decisions;
}

// A deterministic primary key blocks duplicate invitations. State stays separate
// from transport status, which delivery receipts may change independently.
export async function reserve(db,c,due){
  const r=await db.query(`insert into communications_log(id,channel,recipient,purpose,status,metadata)
    values ($1,'whatsapp',$2,$3,'pending',$4::jsonb) on conflict (id) do nothing returning id`,
    [c.id,c.recipient,purpose,JSON.stringify({due,expires:c.end,language:"fr",sender:pinned.phoneId,phase:"sending",consent:true})]);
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
    where id=$1 and recipient=$2 and purpose=$3 and provider_message_id=$4
    and (metadata->>'phase'='waiting' or ($5='cancelled' and metadata->>'phase'='confirmed'))
    and (metadata->>'expires')::bigint=$7 and (metadata->>'due')::bigint < $7
    and (metadata->>'due')::bigint > extract(epoch from clock_timestamp())*1000 returning id`,
    [c.id,c.recipient,purpose,d.parent,d.state,d.message,c.end]);
  return result.rows.length===1;
}
export async function dueNow(db,c,claim=false){
  const where=`where id=$1 and recipient=$2 and purpose=$3 and metadata->>'phase'='confirmed'
    and metadata->>'sender'=$4 and metadata->>'language'='fr' and metadata->'consent'='true'::jsonb
    and (metadata->>'expires')::bigint=$5 and $5 > extract(epoch from clock_timestamp())*1000
    and extract(epoch from clock_timestamp())*1000 - (metadata->>'due')::bigint between 0 and 59999`;
  const r=await db.query(claim?
    `update communications_log set metadata=metadata||jsonb_build_object('phase','claimed','claimedAt',now()) ${where} returning id`:
    `select id from communications_log ${where}`,[c.id,c.recipient,purpose,pinned.phoneId,c.end]);
  return r.rows.length===1;
}

export function separateTrunk(rows,line,approvedHash) {
  if(!Array.isArray(rows)||!approvedHash)return false;
  const source=rows.find(x=>x.phone_number_id===line);
  const protectedLines=rows.filter(x=>x.phone_number?.replace(/\D/g,"").endsWith("4672"));
  const user=source?.outbound_trunk?.username;
  return source?.phone_number?.replace(/\D/g,"")===pinned.digits && source.supports_outbound===true &&
    source.provider==="sip_trunk" && !!user && !!source.outbound_trunk.address &&
    hash(source.outbound_trunk.address+"|"+user)===approvedHash &&
    protectedLines.length===1 && !!protectedLines[0].outbound_trunk?.username &&
    user.toLowerCase()!==protectedLines[0].outbound_trunk.username.toLowerCase();
}
