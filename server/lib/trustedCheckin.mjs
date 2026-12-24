import {agent} from "./privateAppointment.mjs";
import {randomUUID,createHmac} from "node:crypto";

// A working participant agent alone cannot handle third-party alerts.
// Check the actual start edge before enrolment and again before dispatch.
export function alertWorkflowReady(info){
  const flow=info?.workflow;
  const starts=Object.entries(flow?.nodes??{}).filter(([,node])=>node?.type==="start");
  if(info?.agent_id!==agent||starts.length!==1)return false;
  const [id,start]=starts[0];
  const edge=flow.edges?.[start.edge_order?.[0]];
  const condition=edge?.forward_condition,expr=condition?.expression;
  if(edge?.source!==id||condition?.type!=="expression"||expr?.type!=="eq_operator"||
    expr.left?.type!=="dynamic_variable"||expr.left.name!=="call_purpose"||
    expr.right?.type!=="string_literal"||expr.right.value!=="trusted_contact_alert")return false;
  const target=flow.nodes[edge.target],prompt=target?.conversation_config?.agent?.prompt;
  return target?.type==="override_agent"&&Array.isArray(prompt?.tool_ids)&&prompt.tool_ids.length===0&&
    !target.additional_tool_ids?.length&&typeof prompt.prompt==="string"&&prompt.prompt.includes("{{alert_reason}}");
}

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

const freshness=120000;
const fallbackDelay=300000;
const proof=(key,token,message)=>createHmac("sha256",key)
  .update(JSON.stringify(["trusted-ack",token,message])).digest("hex");

// Match the active enrolment and route as well as the alert token. PostgreSQL
// rechecks the predicate after waiting for a competing write to this row.
const binding=`id=$1 and purpose=$2 and metadata->>'phase'='active'
  and metadata->'consent'='true'::jsonb and metadata->>'channel'='phone'
  and metadata->>'receipt'=$3 and metadata->>'sender'=$4 and metadata->>'line'=$5
  and metadata->>'trusted'=$6 and metadata->>'language'=$7
  and metadata->'alert'->>'token'=$8`;
const args=(id,purpose,p)=>[id,purpose,p.receipt,p.sender,p.line,p.trusted,p.language,p.alert.token];

export async function acknowledgeAlert(db,purpose,key,route,m,reveal){
  const token=m.payload.slice("weekly:trusted:".length);
  if(typeof m.replyTo!=="string"||!m.replyTo||m.replyTo.length>512||!/^[a-f0-9-]{36}$/.test(token))return;
  const {rows}=await db.query(`select id,metadata from communications_log where purpose=$1
    and metadata->>'phase'='active' and metadata->'alert'->>'token'=$2`,[purpose,token]);
  for(const {id,metadata:p} of rows){
    if(!p.trusted||p.sender!==route.phoneId||p.line!==route.line||m.text!==ackLabels[p.language]||
       JSON.parse(reveal(key,p.trusted)).numero!==m.from)continue;
    // Only buffer during the actual WhatsApp request. Store bounded keyed
    // digests, never unverified reply IDs. A late commit sees the bound ID.
    await db.query(`update communications_log set metadata=case
      when metadata->'alert'->>'message'=$9 then metadata-'alert'
      else jsonb_set(metadata,'{alert,early}',coalesce(metadata#>'{alert,early}','{}'::jsonb)
        || jsonb_build_object($10::text,true)) end
      where ${binding} and (
        (metadata->'alert'->>'message'=$9 and (metadata#>>'{alert,stage}' in ('phone','claimed') or (metadata#>>'{alert,stage}'='accepted' and metadata#>>'{alert,leg}'='whatsapp')))
        or (metadata#>>'{alert,stage}'='requesting' and metadata#>>'{alert,leg}'='whatsapp'
          and length(coalesce(metadata#>>'{alert,early}',''))<1024))`,
      [...args(id,purpose,p),m.replyTo,proof(key,token,m.replyTo)]);
  }
}

// Receipt updates and the send result can arrive in either order. Retry only
// the database comparison, never a provider request. A new enrolment, STOP,
// acknowledgement or a different alert token invalidates this operation.
async function reviseAlert(db,params,change){
  for(let retry=0;retry<8;retry++){
    const {rows}=await db.query(`select metadata->'alert' as alert from communications_log where ${binding}`,params);
    const current=rows[0]?.alert;
    if(!current)return;
    const next=change(current);
    if(next===undefined)return;
    const result=await db.query(`update communications_log set metadata=case
      when $10::jsonb is null then metadata-'alert' else jsonb_set(metadata,'{alert}',$10::jsonb) end
      where ${binding} and metadata->'alert'=$9::jsonb returning id`,
      [...params,JSON.stringify(current),next===null?null:JSON.stringify(next)]);
    if(result.rows.length)return;
  }
  throw Error("Concurrent trusted alert updates");
}

function deadline(a,event,now){
  const sent=a.whatsappSentAt,cap=sent+2*fallbackDelay;
  if(!event)return {...a,at:cap,delivery:"pending"};
  // A read receipt proves delivery by this time. Prefer the earliest proof.
  // Never let duplicate failures or stale 'sent' events restart the timer.
  const failed=event.status==="failed";
  const due=failed?sent+fallbackDelay:Math.max(sent,event.time)+fallbackDelay;
  return {...a,delivery:failed?"failed":"delivered",event,
    at:Math.min(cap,Math.max(due,now))};
}
function prefer(old,event){
  if(!old)return true;
  if(event.status==="failed")return false;
  return old.status==="failed"||event.time<old.time;
}

// Called only after Meta signature, business account and sender validation.
export async function recordAlertDelivery(db,purpose,key,route,reveal,status,now=Date.now()){
  const time=Date.parse(status.at);
  if(!["delivered","read","failed"].includes(status.status)||!Number.isFinite(time)||time>now+1000||
    typeof status.id!=="string"||!status.id.startsWith("wamid."))return;
  const {rows}=await db.query(`select id,metadata from communications_log where purpose=$1
    and metadata->>'phase'='active' and metadata->>'sender'=$2 and metadata->>'line'=$3
    and ((metadata#>>'{alert,message}'=$4 and metadata#>>'{alert,stage}'='phone')
      or (metadata#>>'{alert,stage}'='requesting' and metadata#>>'{alert,leg}'='whatsapp'))`,
    [purpose,route.phoneId,route.line,status.id]);
  for(const {id,metadata:p} of rows){
    if(!p.trusted)continue;
    const contact=JSON.parse(reveal(key,p.trusted));
    if(contact.numero!==status.recipient||contact.canal!=="les_deux")continue;
    const event={status:status.status,time};
    await reviseAlert(db,args(id,purpose,p),a=>{
      if(!Number.isFinite(a.whatsappSentAt)||time<Math.floor(a.whatsappSentAt/1000)*1000)return;
      if(a.stage==="requesting"&&a.leg==="whatsapp"){
        const digest=proof(key,a.token,status.id);
        const pending=a.statuses||{};
        if(!prefer(pending[digest],event)||(!pending[digest]&&Object.keys(pending).length>=8))return;
        return {...a,statuses:{...pending,[digest]:event}};
      }
      if(a.stage!=="phone"||a.message!==status.id||!prefer(a.event,event)||
        now>a.at+freshness||now>=a.whatsappSentAt+2*fallbackDelay)return;
      return deadline(a,event,now);
    });
  }
}

export async function deliverAlerts(db,purpose,key,route,reveal,ready,send,clock=Date.now){
  const now=clock();
  // A missed tick must leave an observable outcome. Never retry a request
  // whose result is unknown, even when its worker died before recording it.
  await db.query(`update communications_log set metadata=jsonb_set(metadata,'{alert}',
    ((metadata->'alert')-'early'-'statuses')||jsonb_build_object('stage',
      case when metadata#>>'{alert,stage}'='requesting' then 'unconfirmed' else 'expired' end,
      'leg',coalesce(metadata#>>'{alert,leg}',metadata#>>'{alert,stage}'),'endedAt',$4::bigint))
    where purpose=$1 and metadata->>'phase'='active' and metadata->>'sender'=$2 and metadata->>'line'=$3
    and metadata#>>'{alert,stage}' in ('whatsapp','phone','claimed','requesting')
    and (metadata#>>'{alert,at}')::bigint < $4::bigint-$5::bigint
      - case when metadata#>>'{alert,stage}'='requesting' then 30000 else 0 end`,
    [purpose,route.phoneId,route.line,now,freshness]);
  const {rows}=await db.query(`select id,metadata from communications_log where purpose=$1
    and metadata->>'phase'='active' and metadata->'alert'->>'stage' in ('phone','whatsapp')
    and (metadata->'alert'->>'at')::bigint between $2 and $3
    order by metadata->'alert'->>'at' limit 100`,[purpose,now-freshness,now]);
  for(const {id,metadata:p} of rows){
    if(!p.trusted||!p.consent||p.channel!=="phone"||p.line!==route.line||p.sender!==route.phoneId)continue;
    const c=trustedContact({channel:p.channel,phone:reveal(key,p.number),proche:JSON.parse(reveal(key,p.trusted))});
    if(!c)continue;
    const a=p.alert,params=args(id,purpose,p);
    const claim={...a,stage:"claimed",leg:a.stage,claimId:randomUUID()};

    const set=async(old,value)=>db.query(`update communications_log set metadata=jsonb_set(metadata,'{alert}',$4::jsonb)
      where id=$1 and purpose=$2 and metadata->'alert'=$3::jsonb
      and metadata->>'receipt'=$5 and metadata->>'phase'='active' returning id`,
      [id,purpose,JSON.stringify(old),JSON.stringify(value),p.receipt]);
    if(!(await set(a,claim)).rows.length)continue;
    const stale=()=>clock()>a.at+freshness;
    const expire=old=>set(old,{...claim,stage:"expired",endedAt:clock()});
    if(stale()){await expire(claim);continue}
    let eligible=false;
    try{eligible=await ready(c.numero,p.language,a.stage)}catch{ /* retry only before dispatch */ }
    if(stale()){await expire(claim);continue}
    if(!eligible){await set(claim,a);continue}
    // Last cancellable boundary. No asynchronous policy or quota lookup
    // between this conditional transition and the provider request.
    const request={...claim,stage:"requesting",...(a.stage==="whatsapp"?{whatsappSentAt:clock()}:{})};
    const gate=await db.query(`update communications_log set metadata=jsonb_set(metadata,'{alert}',$10::jsonb)
      where ${binding} and metadata->'alert'=$9::jsonb and metadata->>'number'=$11
      and (metadata#>>'{alert,at}')::bigint between $12 and $13 returning id`,
      [...params,JSON.stringify(claim),JSON.stringify(request),p.number,clock()-freshness,clock()]);
    if(!gate.rows.length)continue;
    if(stale()){await expire(request);continue}
    let message;
    try{message=await send(c.numero,p.language,a.stage,a.token,c)}catch{ /* ambiguous, never redial */ }
    const acceptedAt=clock();
    const accepted=typeof message==="string"&&message.trim().length>0;
    const fallback=c.canal==="les_deux"&&a.stage==="whatsapp";
    await reviseAlert(db,params,current=>{
      if(current.stage!=="requesting"||current.claimId!==claim.claimId)return;
      if(!accepted){
        if(fallback&&message?.rejected===true)
          return deadline({...request,stage:"phone",leg:"phone"},{status:"failed",time:acceptedAt},acceptedAt);
        // No ID and no definitive rejection means an ambiguous submission.
        return {...request,stage:"unconfirmed",endedAt:acceptedAt};
      }
      const digest=proof(key,a.token,message);
      if(a.stage==="whatsapp"&&current.early?.[digest])return null;
      const next={...request,stage:fallback?"phone":"accepted",leg:fallback?"phone":a.stage,message,acceptedAt,
        ...(a.stage==="whatsapp"?{whatsappAcceptedAt:acceptedAt}:{})};
      return fallback?deadline(next,current.statuses?.[digest],acceptedAt):next;
    });
  }
}
