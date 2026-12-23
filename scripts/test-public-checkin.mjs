import assert from "node:assert/strict";
import {hash,agent} from "../server/lib/privateAppointment.mjs";
import {receive,parseRequest,dispatch,finish,nextDue} from "../server/lib/publicCheckin.mjs";
const now=Date.parse("2032-03-27T09:00:00Z");
const key="a".repeat(64),route={digits:"34856634176",line:"test",phoneId:"mock"};
const phone="+34600000000";
const msg=(from=phone,language="es",time="10:01")=>{
 const body=(language==="es"?"VYVA · Confirmo llamadas automáticas semanales en español\nsáb, dom · 10:01 · Paris\nReintentos sin respuesta: 2 x 10 min":
  "VYVA · Je confirme les appels automatiques hebdomadaires en français\nsam, dim · 10:01 · Paris\nRappels sans réponse: 2 x 10 min").replace("10:01",time);
 return {id:"wamid.example"+from,type:"text",text:body+"\n#"+hash(from+"|"+body).slice(0,16),from,receivedAt:new Date(now).toISOString()};
};
assert.equal(parseRequest(msg()).language,"es");
assert.equal(parseRequest(msg(phone,"fr")).language,"fr");
assert(!parseRequest({...msg(),from:"+34600000001"}));
assert(!parseRequest({...msg(),type:"button"}));
assert(!parseRequest({...msg(),text:msg().text.replace("10:01","21:09")}));
assert.equal(nextDue(parseRequest(msg()),now),now+60000);
assert.equal(nextDue(parseRequest(msg()),now+60000),now+60000+23*3600000);
for(let minute=0;minute<1440;minute++){
 const time=[Math.floor(minute/60),minute%60].map(n=>String(n).padStart(2,"0")).join(":");
 assert.equal(parseRequest(msg(phone,"es",time)).time,time);
}
for(const bad of ["24:00","00:60","9:11","-1:00"])assert(!parseRequest(msg(phone,"es",bad)));
const sunday={days:[7],time:"02:30"};
assert.equal(nextDue(sunday,Date.parse("2032-03-27T23:00Z")),Date.parse("2032-03-28T01:30Z"));
const fold=nextDue(sunday,Date.parse("2032-10-30T22:00Z"));
assert.equal(fold,Date.parse("2032-10-31T00:30Z"));
assert.equal(nextDue(sunday,fold),Date.parse("2032-11-07T01:30Z"));
if(process.argv.includes("--db")){
 const db=new (await import("@electric-sql/pglite")).PGlite();
 await db.exec("create table communications_log(id uuid primary key,channel text,recipient text,purpose text,status text,metadata jsonb)");
 const acks=[],calls=[];
 const submit=(m,at=now)=>receive(db,key,route,m,async()=>true,async(...args)=>acks.push(args),at);
 const tick=at=>dispatch(db,key,route,async()=>true,async body=>{calls.push(body);return {success:true,conversation_id:"conv_"+body.to_number.slice(-2)}},at);
 await tick(now);assert.equal(calls.length,0);
 const earlyStop={...msg("+34600000002"),id:"wamid.stop",text:"STOP VYVA",receivedAt:new Date(now+10000).toISOString()};
 await submit(earlyStop,now+10000);await submit(msg("+34600000002"),now+11000);
 assert.equal(acks.length,1);acks.length=0;
 await assert.rejects(receive(db,key,route,msg(),async()=>true,async()=>{throw Error("transport")},now));
 await submit(msg());await submit(msg());assert.equal(acks.length,1);
 await submit(msg("+34600000001","fr"));assert.equal(acks.length,2);
 await tick(now);assert.equal(calls.length,0);
 const due=now+60000;
 await Promise.all([tick(due),tick(due)]);
 assert.equal(calls.length,2);
 assert.equal(calls.find(x=>x.to_number===phone).conversation_initiation_client_data.conversation_config_override.agent.language,"es");
 assert.equal(calls.find(x=>x.to_number!==phone).conversation_initiation_client_data.conversation_config_override.agent.language,"fr");
 const event={type:"call_initiation_failure",data:{agent_id:agent,conversation_id:"conv_00",failure_reason:"busy",metadata:{type:"sip",body:{from_number:"+"+route.digits,to_number:phone}}}};
 await finish(db,key,route,event,due);
 await finish(db,key,route,event,due);
 await tick(due+600000);assert.equal(calls.length,3);
 const stop={...msg(),id:"wamid.cancel",text:"STOP VYVA",receivedAt:new Date(due+700000).toISOString()};
 await submit(stop,due+700000);await submit(msg(),due+700000);
 await tick(due+23*3600000);assert.equal(calls.length,4);assert.notEqual(calls.at(-1).to_number,phone);
 await db.exec("truncate communications_log");
 await submit(msg(phone,"es","23:59"));
 const late=Date.parse("2032-03-27T22:59Z");
 await tick(late);assert.equal(calls.length,5);
 await finish(db,key,route,event,late);
 await tick(late+600000);assert.equal(calls.length,6);
 await db.close();
}
console.log("Weekly check-in tests passed");
