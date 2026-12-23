import assert from "node:assert/strict";
import {config, hash, selection, invitation, templateName, templateOK, translations, voiceReady, agent, replies, reserve, sent, decide, dueNow, separateTrunk, callBody, finishCall} from "../server/lib/privateAppointment.mjs";
const now=Date.now(),due=Math.ceil(now/60000)*60000+180000;
const invite="b".repeat(64),heure=new Intl.DateTimeFormat("fr-FR",{timeZone:"Europe/Paris",hour:"2-digit",minute:"2-digit"}).format(due);
const db=process.argv.includes("--db")?new (await import("@electric-sql/pglite")).PGlite():null;
if(db)await db.exec("create table communications_log(id uuid primary key,channel text,recipient text,purpose text,status text,metadata jsonb,provider_message_id text,sent_at timestamptz)");
for(const [country,language,expected] of [["ES",undefined,"es"],["FR",undefined,"fr"],["ES","fr","fr"]]){
 const es=country==="ES",phone=es?"+34600000000":"+33639980001";
 const sender=es?{accountId:"1154439700568227",phoneId:"1415540394986232",tokenEnv:"META_VYVA_HEALTH_ACCESS_TOKEN"}:
   {accountId:"fake",phoneId:"fake-fr",tokenEnv:"META_VYVA_FRANCE_ACCESS_TOKEN"};
 const env={PRIVATE_CHECKIN_PHONE:phone,PRIVATE_CHECKIN_INVITE_HASH:hash(invite),PRIVATE_CHECKIN_EXPIRES:new Date(now+7200000).toISOString(),
   PRIVATE_CHECKIN_MARKET:country,PRIVATE_CHECKIN_FR_ENABLED:"1",PRIVATE_CHECKIN_FR_PHONE_ID:"fake-fr",PRIVATE_CHECKIN_FR_ACCOUNT_ID:"fake",
   PRIVATE_CHECKIN_ENABLED:"1",VERCEL_ENV:"production"};
 const c=config(env,[sender]);
 assert(!config(env,[sender],c.end+1));
 assert.equal(config(env,[sender],c.end+1,true).id,c.id);
 assert(!config(env,[sender],c.end+86400000,true));
 assert(c.route.digits.endsWith(es?"4176":"0212"));
 for(const bad of [{VERCEL_ENV:"preview"},{PRIVATE_CHECKIN_ENABLED:"0"},{PRIVATE_CHECKIN_MARKET:""},{PRIVATE_CHECKIN_MARKET:es?"FR":"ES"}])assert(!config({...env,...bad},[sender]));
 if(!es)assert(!config({...env,PRIVATE_CHECKIN_FR_ENABLED:"0"},[sender]));
 for(const wrong of [[],[sender,sender],[{...sender,phoneId:"wrong"}]])assert(!config(env,wrong));
 assert(!config(env,[sender],now+7300000));
 const request={consent:true,due,phone,invite,country,language,jours:"1,2,3,4,5,6,7",heure};
 const prefs=selection(request,c);
 assert.equal(prefs.language,expected);
 for(const bad of [{consent:false},{language:"de"},{country:"IT"},{invite:"a".repeat(64)},{phone:"+34000000001"},{due:now},{due:c.end},{heure:"bad"},{jours:""}])assert(!selection({...request,...bad},c));
 const copy=translations[expected],template={name:templateName,status:"APPROVED",category:"UTILITY",language:expected,
  components:[{type:"BODY",text:copy.body},{type:"BUTTONS",buttons:copy.buttons.map(text=>({text,type:"QUICK_REPLY"}))}]};
 assert(templateOK([template],expected));
 for(const delta of [{status:"PENDING"},{category:"MARKETING"},{name:"other"},{language:"de"},{components:[]}])assert(!templateOK([{...template,...delta}],expected));
 assert(!voiceReady({agent_id:agent},expected));
 const line={phone_number_id:c.route.line,phone_number:c.route.digits,provider:"sip_trunk",supports_outbound:true,outbound_trunk:{address:"test.invalid",username:"test",has_auth_credentials:true}};
 const trunk=hash("test.invalid|test"),other={...line,phone_number:"0004672",phone_number_id:"other"};
 assert(!separateTrunk([line],c,trunk));assert(!separateTrunk([line,other],c,trunk));
 other.outbound_trunk={...other.outbound_trunk,username:"separate"};
 assert(separateTrunk([line,other],c,trunk));assert(!separateTrunk([line,line,other],c,trunk));assert(!separateTrunk([line,other],c,"stale"));
 const wa=invitation(c,prefs);
 assert.equal(wa.template.language.code,expected);
 const event=i=>({object:"whatsapp_business_account",entry:[{id:sender.accountId,changes:[{field:"messages",value:{metadata:{phone_number_id:sender.phoneId},
   messages:[{from:phone.slice(1),id:"wamid.in"+i,type:"button",context:{id:"wamid.out"},button:{text:copy.buttons[i],payload:wa.template.components[i+1].parameters[0].payload}}]}}]}]});
 const [yes]=replies(event(0),c),[no]=replies(event(1),c);
 assert.equal(yes.state,"confirmed");assert.equal(no.state,"cancelled");
 assert.deepEqual(replies(event(0),{...c,phone:"+34000000001"}),[]);
 assert.deepEqual(replies(event(0),{...c,route:{...c.route,phoneId:"wrong"}}),[]);
 if(db)for(const scenario of ["cancel","done","busy"]){
  await db.exec("truncate communications_log");
  assert(await reserve(db,c,prefs));assert(!await reserve(db,c,prefs));
  await assert.rejects(decide(db,c,yes),/Awaiting WhatsApp receipt/);
  await assert.rejects(decide(db,c,no),/Awaiting WhatsApp receipt/);
  await sent(db,c,"wamid.out");
  assert(!await decide(db,c,{...yes,parent:"wamid.other"}));
  assert(!await decide(db,c,{...yes,language:"de"}));
  assert(await decide(db,c,yes));assert(!await decide(db,c,yes));assert(!await dueNow(db,c));
  if(scenario==="cancel"){assert(await decide(db,c,no));assert(!await decide(db,c,yes))}
  await db.exec("update communications_log set metadata=metadata||jsonb_build_object('due',floor(extract(epoch from now())*1000)-500)");
  if(scenario==="cancel"){assert(!await dueNow(db,c));continue}
  const saved=await dueNow(db,c);
  assert.equal(saved,expected);
  const claims=await Promise.all([dueNow(db,c,saved),dueNow(db,c,saved)]);
  assert.equal(claims.filter(Boolean).length,1);
  const body=callBody(c,saved);
  assert.equal(body.conversation_initiation_client_data.conversation_config_override.agent.language,expected);
  assert.equal(body.agent_phone_number_id,c.route.line);
  const data={...body,status:"done",conversation_id:"fake",metadata:{phone_call:{direction:"outbound",external_number:phone,agent_number:"+"+c.route.digits}}};
  if(scenario==="busy"){
    const failure={type:"call_initiation_failure",data:{agent_id:agent,conversation_id:"fake",metadata:{type:"sip",body:{from_number:"+"+c.route.digits,to_number:phone}}}};
    assert(!await finishCall(db,c,failure));
    await db.exec("update communications_log set metadata=metadata||jsonb_build_object('phase','dispatched','conversation','fake')");
    assert(!await finishCall(db,c,{...failure,data:{...failure.data,conversation_id:"wrong"}}));
    assert(await finishCall(db,c,failure));assert(!await finishCall(db,c,failure));assert(!await dueNow(db,c,saved));
    continue;
  }
  const cb={type:"post_call_transcription",data};
  assert(!await finishCall(db,c,{...cb,data:{...data,agent_id:"wrong"}}));
  assert(await finishCall(db,c,cb));assert(!await finishCall(db,c,cb));assert(!await dueNow(db,c,saved));
 }
 console.log("Passed",country,expected,db?"including database transitions":"routing");
}
await db?.close();
