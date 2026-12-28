// Offline only. Same disposable PGlite installation as test-consumer-trial.
import { healthInboundMessages } from "../server/lib/vyvaHealthInbound.ts";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { medPlan, nextMed, message, approved, store, dispatchMed, names, copy } from "../server/lib/medReminder.mjs";
import { localDay } from "../server/lib/scheduleZone.mjs";
import { reserve } from "../server/lib/consumerTrial.mjs";
process.env.B2C_PUBLIC_TRIAL="true";
process.env.B2C_TRIAL_KEY="a".repeat(64);
const key="b".repeat(64),phone="+33600000000";
const input={phone,language:"fr",timeZone:"Europe/Paris",days:"1234567",times:["10:00","16:00"],consent:true};
for(const bad of [{days:""},{days:"11"},{times:["24:00"]},{times:["01:00","01:00"]},{times:[]},
    {timeZone:"Nonsense"},{phone:"+444"},{dose:"example"},{consent:false},{language:"x"},{interval:2}]){
  assert.equal(medPlan({...input,...bad}),undefined);
}
for (const [number,timeZone] of [[phone,"Europe/Paris"],["+34600000000","Europe/Madrid"]]){
 for (const language of Object.keys(copy)){
  const p=medPlan({...input,language,phone:number,timeZone});
  for(const i of [0,1]){
    const body=message(number,p,i?null:"nonce").template;
    const t={language:body.language.code,status:"APPROVED",category:"UTILITY",name:names[i],
      components:[{type:"BODY",text:copy[language][i]}]};
    if(!i)t.components.push({type:"BUTTONS",buttons:copy[language].slice(2,4).map(text=>({type:"QUICK_REPLY",text}))});
    for (const category of ["UTILITY","MARKETING"]){
      const valid={...t,category};
      assert(approved(valid,language,i));
      for(const status of ["PENDING","IN_APPEAL","REJECTED","PAUSED","DISABLED",undefined])
        assert(!approved({...valid,status},language,i));
      for(const bad of [{name:names[1-i]},{language:"invalid"},{components:[]},
        {components:[{type:"BODY",text:"changed"},...t.components.slice(1)]}])
        assert(!approved({...valid,...bad},language,i));
      if(!i){
        const altered=structuredClone(valid);
        altered.components[1].buttons[0].text="changed";
        assert(!approved(altered,language,i));
      }
    }
    for(const category of ["AUTHENTICATION","UNKNOWN",undefined])
      assert(!approved({...t,category},language,i));
  }
 }
}
const at=s=>Date.parse(s+"Z");
const base={...input,start:"2026-03-28",times:["02:30"]};
assert.equal(nextMed(base,at("2026-03-28T15:00")),at("2026-03-30T00:30"));
assert.equal(nextMed(base,at("2026-10-25T00:31")),at("2026-10-26T01:30"));
assert.equal(nextMed({...base,days:"1",timeZone:"America/New_York"},at("2026-12-27T16:00")),at("2026-12-28T07:30"));
assert.equal(nextMed({...base,interval:3},at("2026-03-28T15:00")),at("2026-03-31T00:30"));
const db=new PGlite();
await db.exec(await readFile(new URL("consumer-trial.sql",import.meta.url),"utf8"));
await db.exec("create table communications_log(id uuid primary key,channel text,recipient text,purpose text,status text,metadata jsonb)");
const route={phoneId:"test",line:"test-line"},now=Date.now();
let invite;
const p=medPlan(input,now);
assert.equal(p.start,localDay(now,input.timeZone));
assert(await store.request(db,key,route,phone,p,async b=>{invite=b;return "wamid.example"},now));
const {id}=store.owner(key,phone);
const read=()=>store.read(db,id);
const m={from:phone,receivedAt:new Date(now).toISOString(),replyTo:"wamid.example",
  payload:invite.template.components[1].parameters[0].payload,type:"button"};
const receive=(msg,r=route)=>store.receive(db,key,r,msg,async()=>{},now);
await receive({...m,replyTo:"wrong"});
await receive(m,{...route,phoneId:"wrong"});
await receive({...m,from:"+34600000000"});
await receive({...m,receivedAt:new Date(now-30000).toISOString()});
assert(!(await read()).active);
const envelope={object:"whatsapp_business_account",entry:[{id:"account",changes:[{field:"messages",value:{
  metadata:{phone_number_id:route.phoneId},messages:[{id:"wamid.synthetic",timestamp:String(Math.floor(now/1000)),
  from:phone.slice(1),context:{id:m.replyTo},type:"button",button:{payload:m.payload,text:"Confirmer"}}]
}}]}]};
assert.equal(healthInboundMessages(envelope,route.phoneId,"different").length,0);
const [verified]=healthInboundMessages(envelope,route.phoneId,"account");
assert.equal(verified.payload,m.payload);
const pending=await read();
const prior={sender:route.phoneId,confirmed:now-60000,language:"en",due:now+60000};
await db.query("update communications_log set metadata=$1::jsonb",[JSON.stringify({...pending,active:prior})]);
await receive(verified);
assert.deepEqual((await read()).active,prior);
assert.equal((await read()).pending,null);
assert.equal((await db.query("select * from vyva_private.consumer_trial")).rows.length,0);
await receive({...m,type:"text",text:"STOP MED",payload:null});
assert(!(await read()).active);
await db.query("update communications_log set metadata=$1::jsonb",[JSON.stringify(pending)]);
await receive(verified);
const record=await read();
assert(record.active.trial && !record.pending);
assert(!JSON.stringify(record).includes(phone));
await receive(m);
assert.deepEqual(await read(),record);
let sends=0;
const deps={db,key,routeFor:()=>({route}),eligible:async()=>true,
  send:async(c,b)=>{assert.equal(b.template.name,names[1]);sends++},clock:()=>record.active.due};
const fire=(metadata,extra={})=>dispatchMed({id,metadata},{...deps,...extra});
await Promise.all([fire(record),fire(record)]);
assert.equal(sends,1);
const second=await read();
await fire(second,{clock:()=>second.active.due,eligible:async()=>false});
assert.equal(sends,1);
for(let i=1;i<50;i++)assert(await reserve(db,record.active,phone,"other:"+i));
const third=await read();
await fire(third,{clock:()=>third.active.due});
assert.equal(sends,1);
assert(!(await read()).active);
await db.query("update communications_log set metadata=$1::jsonb",[JSON.stringify(record)]);
await receive({...m,type:"text",text:"STOP MED",payload:null});
assert(!(await read()).active);
await fire(record);
assert.equal(sends,1);
await db.close();
console.log("Med trial checks passed");
