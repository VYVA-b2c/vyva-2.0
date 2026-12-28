import {createHmac} from "node:crypto";

const purpose="med_clock_choice_20261228";
const hash=(key,text)=>createHmac("sha256",key).update(text).digest("hex");
const recipient=(key,route,phone)=>hash(key,[purpose,route.accountId,route.phoneId,phone].join(":"));

// Invoked only after Meta signature, sender and market validation.
// Store immutable decisions, never delete the original shared STOP.
export async function medChoice(db,key,route,m,now=Date.now()){
  if(m.type!=="text"||!m.from.startsWith(route.prefix))return;
  const command=m.text.trim().toUpperCase();
  const allow=command==="START MED";
  if(!allow&&!/^(STOP|BAJA|ARRÊT|ARRETER|ARRÊTER|CANCELAR|ANNULER|PARAR|STOPP|ABBRECHEN)( VYVA| MED)?[.!]?$/.test(command))return;
  const stamp=Date.parse(m.receivedAt);
  if(!Number.isFinite(stamp)||stamp>now+30000||(allow&&now-stamp>300000))return;
  const who=recipient(key,route,m.from);
  const id=hash(key,who+":"+m.id).slice(0,32).replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/,"$1-$2-$3-$4-$5");
  const {rows}=await db.query(`insert into communications_log(id,channel,recipient,purpose,status,metadata)
    values ($1,'whatsapp',$2,$3,'accepted',$4::jsonb) on conflict(id) do nothing returning id`,
    [id,who,purpose,JSON.stringify({allow,stamp})]);
  return {allow,fresh:rows.length===1};
}

export async function blocked(db,key,relay,route,phone,sharedStop,created=Date.now()){
  if(!key||!relay||!route||!phone.startsWith(route.prefix))return true;
  const {rows}=await db.query(`select metadata from communications_log where purpose=$1 and recipient=$2
    order by (metadata->>'stamp')::bigint desc,(metadata->>'allow')::boolean asc limit 1`,
    [purpose,recipient(key,route,phone)]);
  const last=rows[0]?.metadata;
  if(!last)return sharedStop;
  // A new grant cannot resurrect an earlier schedule, pending button or offer.
  if(last.allow!==true||!Number.isSafeInteger(last.stamp)||!Number.isSafeInteger(created)||created<last.stamp)return true;
  if(!sharedStop)return false;
  const result=await db.query(`select exists(select 1 from marketing_content_assets
      where metadata->>'inboundProvider'='meta' and metadata->>'recipientPhone'=$1
      and metadata->>'optOut'='true' and created_at>=to_timestamp($2::float8/1000))
    or exists(select 1 from communications_log where purpose='scheduled_brain_coach_whatsapp_optout'
      and recipient=$3 and created_at>=to_timestamp($2::float8/1000)) as denied`,
    [phone,last.stamp,hash(relay,"scheduled-destination-v1:"+phone)]);
  return result.rows[0]?.denied!==false;
}
