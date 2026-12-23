import assert from "node:assert/strict";
import {separateTrunk,config,hash,validate,templateOK,templateText,templateName,pinned,invitation,replies,reserve,sent,decide,dueNow} from "../server/lib/privateAppointment.mjs";
const now=Date.now(),due=Math.ceil(now/60000)*60000+180000;
const invite="b".repeat(64),phone="+34000000000";
const env={PRIVATE_CHECKIN_PHONE:phone,PRIVATE_CHECKIN_INVITE_HASH:hash(invite),PRIVATE_CHECKIN_EXPIRES:new Date(now+7200000).toISOString(),PRIVATE_CHECKIN_ENABLED:"1",VERCEL_ENV:"production"};
const c=config(env,now);
assert.equal(config({...env,VERCEL_ENV:"preview"}),null);
assert.equal(config(env,now+7300000),null);
const request={consent:true,due,phone,invite,language:"fr"};
assert(validate(request,c));
for(const bad of [{consent:false},{language:"es"},{invite:"a".repeat(64)},{phone:"+34000000001"},{due:now},{due:c.end}])assert(!validate({...request,...bad},c));
const template={name:templateName,status:"APPROVED",category:"UTILITY",language:"fr",components:[{type:"BODY",text:templateText},{type:"BUTTONS",buttons:["Confirmer","Annuler"].map(text=>({text,type:"QUICK_REPLY"}))}]};
assert(templateOK([template]));
for(const delta of [{status:"PENDING"},{category:"MARKETING"},{name:"vyva_private_checkin_fr"},{language:"es"},{components:[]}])assert(!templateOK([{...template,...delta}]));
const buttons=invitation(c,due).template.components.slice(1);
const msg={id:"wamid.in",from:phone.slice(1),context:{id:"wamid.out"},type:"button",button:{text:"Confirmer",payload:buttons[0].parameters[0].payload}};
const event=(message,account=pinned.accountId,line=pinned.phoneId)=>({object:"whatsapp_business_account",entry:[{id:account,changes:[{field:"messages",value:{metadata:{phone_number_id:line},messages:[message]}}]}]});
for(const e of [event(msg,"wrong"),event(msg,undefined,"wrong"),event({...msg,from:"123"}),event({...msg,type:"text"}),event({...msg,context:null}),event({...msg,button:{...msg.button,text:"Annuler"}})])assert.deepEqual(replies(e,c),[]);
const [yes]=replies(event(msg),c),[no]=replies(event({...msg,id:"wamid.cancel",button:{text:"Annuler",payload:buttons[1].parameters[0].payload}}),c);
assert.equal(yes.state,"confirmed");assert.equal(no.state,"cancelled");
console.log("Passed binding, consent, expiry, sender, template and button checks");
if(process.argv.includes("--db")){
 const {PGlite}=await import("@electric-sql/pglite");
 const db=new PGlite();
 await db.exec("create table communications_log(id uuid primary key,channel text,recipient text,purpose text,status text,metadata jsonb,provider_message_id text,sent_at timestamptz)");
 for(const cancel of [true,false]){
  await db.exec("truncate communications_log");
  assert(await reserve(db,c,due));assert(!await reserve(db,c,due));
  await assert.rejects(decide(db,c,yes),/Awaiting WhatsApp receipt/);
  await assert.rejects(decide(db,c,no),/Awaiting WhatsApp receipt/);
  assert(!await dueNow(db,c,true));
  await sent(db,c,"wamid.out");
  assert(!await decide(db,c,{...yes,parent:"wamid.other"}));
  assert(await decide(db,c,yes));assert(!await decide(db,c,yes));assert(!await dueNow(db,c,true));
  if(cancel){assert(await decide(db,c,no));assert(!await decide(db,c,yes))}
  await db.exec("update communications_log set metadata=metadata||jsonb_build_object('due',floor(extract(epoch from now())*1000)-500)");
  assert.equal(await dueNow(db,c),!cancel);
  const claims=await Promise.all([dueNow(db,c,true),dueNow(db,c,true)]);
  assert.equal(claims.filter(Boolean).length,cancel?0:1);
 }
 await db.close();console.log("Passed isolated PostgreSQL duplicate, cancellation, timing and one-shot claim tests");
}

const line={phone_number_id:"line",phone_number:pinned.digits,provider:"sip_trunk",supports_outbound:true,outbound_trunk:{address:"test.invalid",username:"test"}};
const trunk=hash("test.invalid|test");
assert(!separateTrunk([line],"line",trunk));
const other={...line,phone_number:"0004672",phone_number_id:"other"};
assert(!separateTrunk([line,other],"line",trunk));
other.outbound_trunk={...other.outbound_trunk,username:"separate"};
assert(separateTrunk([line,other],"line",trunk));
assert(!separateTrunk([line,other],"line","stale"));
console.log("Passed trunk separation and change checks");
