import assert from "node:assert/strict";
import {PGlite} from "@electric-sql/pglite";
import {reserveAlertCall,schedule,invite,receive,dispatch,finish,purpose,reveal} from "../server/lib/publicCheckin.mjs";
import {agent} from "../server/lib/privateAppointment.mjs";
import {alertWorkflowReady,alertBody,afterCall,deliverAlerts,approved,alertTemplate} from "../server/lib/trustedCheckin.mjs";
const flow={nodes:{start:{type:"start",edge_order:["guard"]}},edges:{}};
assert.equal(alertWorkflowReady({agent_id:agent,workflow:flow}),false);
flow.edges.guard={source:"start",target:"alert",forward_condition:{type:"expression",expression:{
  type:"eq_operator",left:{type:"dynamic_variable",name:"call_purpose"},
  right:{type:"string_literal",value:"trusted_contact_alert"}
}}};
flow.nodes.alert={type:"override_agent",conversation_config:{agent:{prompt:{tool_ids:[],prompt:"{{alert_reason}}"}}}};
assert.equal(alertWorkflowReady({agent_id:agent,workflow:flow}),true);
flow.nodes.alert.additional_tool_ids=["manage_checkin_calls"];
assert.equal(alertWorkflowReady({agent_id:agent,workflow:flow}),false);
const key="a".repeat(64),route={digits:"34856634176",line:"mock",phoneId:"test"};
const phone="+34600000000",proche={numero:"+34600000001",nom:"Ana Test",participant_first_name:"Sam Example",autorisation:"oui",accord:"oui",quand:"un",canal:"les_deux"};
const input={phone,language:"fr",consent:true,days:[1,2,3,4,5,6,7],time:"10:01",retries:2,delay:10,channel:"phone",proche};
for(const bad of [{numero:phone},{accord:"non"},{autorisation:"non"},{canal:"both"},{quand:"unknown"}])
  assert(!schedule({...input,proche:{...proche,...bad}}));
assert(!schedule({...input,channel:"whatsapp",delay:0,retries:0}));
const data=(value,request=false)=>({status:"done",analysis:{data_collection_results:{checkin_disposition:{value},trusted_contact_requested:{value:request}}}});
const base={...input,call:"id",attempted:0,due:999999999};
for(const [i,quand] of ["un","deux","trois"].entries()){
  for(const delay of [10,15,30]){
    const p={...base,delay,misses:i},c={...proche,quand};
    const miss=afterCall(p,data("voicemail"),c,0);
    assert.equal(miss.due,delay*60000);
    assert.equal(miss.alert.stage,"whatsapp");
    assert(!afterCall({...p,misses:i+1},data("voicemail"),c,0).alert);
    assert(!afterCall({...p,attempted:2},data("voicemail"),c,0).due);
    assert(!afterCall(p,data("unknown"),c,0).alert);
  }
}
for(const lang of ["es","en","pt","fr","de"])for(const quand of ["demande","un"]){
 const body=alertBody(route,proche.numero,lang,"alert-id",{...proche,quand,memories:"private"});
 assert.equal(body.agent_id,agent);
 assert.equal(body.agent_phone_number_id,route.line);
 assert.deepEqual(body.conversation_initiation_client_data.dynamic_variables,{
   call_purpose:"trusted_contact_alert",alert_reason:quand==="demande"?"user_request":"missed_calls",
   participant_first_name:"Sam",trusted_contact_first_name:"Ana",preferred_language:lang,appointment_id:"alert-id"
 });
}
const manual={...proche,quand:"demande",canal:"appel"};
assert(!afterCall(base,data("voicemail"),manual,0).alert);
assert.equal(afterCall(base,data("participant_confirmed",true),manual,0).alert.stage,"phone");
assert(!approved({category:"MARKETING",status:"APPROVED",name:alertTemplate,language:"fr"},"fr","fr"));
const now=Date.parse("2032-03-27T09:00:00Z");
for(const scenario of ["ack","fallback","stop","answered"]){
 const db=new PGlite();
 await db.exec("create table communications_log(id uuid primary key,channel text,recipient text,purpose text,status text,metadata jsonb)");
 const reserve=()=>reserveAlertCall(db,key,proche.numero,now,1);
 assert.equal((await Promise.all([reserve(),reserve()])).filter(Boolean).length,1);
 assert(await reserveAlertCall(db,key,proche.numero,now+86400000,1));
 const read=async()=> (await db.query("select metadata from communications_log where purpose=$1",[purpose])).rows[0].metadata;
 let payload,appointment,at=now;
 const yes=async()=>true;
 const inbound=m=>receive(db,key,route,{from:phone,id:"wamid.example",type:"button",receivedAt:new Date(at).toISOString(),...m},yes,async()=>{},at);
 await invite(db,key,route,phone,schedule(input),async body=>{
   payload=body.template.components[1].parameters[0].payload;
   return "wamid.invite";
 },now);
 await inbound({text:"Confirmer",replyTo:"wamid.invite",payload});
 const active=await read();
 assert(!JSON.stringify(active).includes(proche.numero));
 assert.equal(JSON.parse(reveal(key,active.trusted)).numero,proche.numero);
 at=active.due;
 const tick=()=>dispatch(db,key,route,yes,async b=>{
   assert.equal(b.agent_id,agent);
   const vars=b.conversation_initiation_client_data.dynamic_variables;
   assert.equal(vars.call_purpose,"checkin");
   assert.equal(vars.alert_reason,"none");
   assert.equal(vars.participant_first_name,"Sam");
   assert.equal(vars.trusted_contact_first_name,"Ana");
   appointment=b.conversation_initiation_client_data.dynamic_variables.appointment_id;
   return {success:true,conversation_id:"conv_"+appointment};
 },at);
 const end=(value,poll=false)=>finish(db,key,route,{type:"post_call_transcription",data:{
   ...(poll?{status:"done"}:data(value)),agent_id:agent,conversation_id:"conv_"+appointment,metadata:{phone_call:{direction:"outbound",agent_number:"+"+route.digits,external_number:phone}},
   conversation_initiation_client_data:{dynamic_variables:{appointment_id:appointment}}
 }},at,poll);
 await tick();
 await end(undefined,true);
 assert.equal((await read()).outcome,"dispatched");
 await Promise.all([end("voicemail"),end("voicemail")]);
 const missed=await read();
 assert.equal(missed.misses,1);
 assert.equal(missed.due,at+600000);
 const legs=[];
 const flush=()=>deliverAlerts(db,purpose,key,route,reveal,yes,async(to,lang,leg,token,c)=>{
   assert.equal(c.participant_first_name,"Sam");assert.equal(c.nom,"Ana Test");
   assert.equal(to,proche.numero);legs.push(leg);return "wamid.contact";
 },()=>at);
 if(scenario==="answered"){
   at=missed.due;await tick();await end("participant_confirmed");
   assert.equal((await read()).misses,0);assert.equal((await read()).alert,null);
   assert((await read()).due>at+600000);
 }else{
   await Promise.all([flush(),flush()]);
   assert.deepEqual(legs,["whatsapp"]);
   const ack={payload:"weekly:trusted:"+missed.alert.token,text:"Bien reçu",replyTo:"wamid.contact"};
   await inbound(ack);
   if(scenario==="ack")await inbound({...ack,from:proche.numero});
   if(scenario==="stop")await inbound({type:"text",text:"STOP VYVA"});
   at+=599999;await flush();assert.equal(legs.length,1);
   at++;await flush();await flush();
   assert.deepEqual(legs,scenario==="fallback"?["whatsapp","phone"]:["whatsapp"]);
 }
 await db.close();
}
console.log("Trusted contact offline scenarios passed");
