import { createHmac } from "node:crypto";
import { tracked, canBookMed, activateMed, medReceipt, reserveMed } from "../server/lib/medTrial.mjs";
// Offline only. Same disposable PGlite installation as test-consumer-trial.
import { healthInboundMessages, healthDeliveryStatuses, validHealthSignature } from "../server/lib/vyvaHealthInbound.ts";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { maintainMed, medPlan, nextMed, message, medTemplatesReady, store, dispatchMed, names, copy } from "../server/lib/medReminder.mjs";
import { localDay } from "../server/lib/scheduleZone.mjs";
import { activateTrial, reserve } from "../server/lib/consumerTrial.mjs";
process.env.B2C_PUBLIC_TRIAL="false";
process.env.B2C_TRIAL_KEY="a".repeat(64);
const key="b".repeat(64),phone="+33600000000";
const input={phone,language:"fr",timeZone:"Europe/Paris",days:"1234567",times:["10:00","16:00"],consent:true};
for(const bad of [{paid:true},{trial:"spoof"},{days:""},{days:"11"},{times:["24:00"]},{times:["01:00","01:00"]},{times:[]},
    {timeZone:"Nonsense"},{phone:"+444"},{dose:"example"},{consent:false},{language:"x"},{interval:2}]){
  assert.equal(medPlan({...input,...bad}),undefined);
}
// Graph read-back, one row per locale. Columns are France and Spain
// schedule/reminder IDs, then the index classified as Marketing (-1 for neither).
const records = [
  ["en_GB","1505362151783230","2217961522175791","2208086053155436","3084609951885174",1],
  ["fr","1531876635521120","29233453963024185","1578811504075673","1900319794303837",0],
  ["es","2876710962725082","2118501062108112","1108620958862656","1836312487598583",-1],
  ["de","1140397305721992","1198374202730037","1479344071064544","1491465336474641",-1],
  ["pt_PT","997209773260054","1594406292595241","1718008799775098","2095242454445149",0],
];
assert.deepEqual(names,["vyva_med_schedule_v1","vyva_med_reminder_v1"]);
for (const [market,accountId] of ["1851759699426948","1154439700568227"].entries()) {
  const c={route:{accountId}};
  const data=records.flatMap(([locale,...ids])=>names.map((name,i)=>{
    const text=copy[locale.slice(0,2)];
    const components=[{type:"BODY",text:text[i]}];
    if (!i) components.push({type:"BUTTONS",buttons:text.slice(2,4).map(text=>({type:"QUICK_REPLY",text}))});
    return {name,id:ids[market*2+i],language:locale,status:"APPROVED",
      category:ids[4]===i?"MARKETING":"UTILITY",components};
  }));
  for (const [locale,...ids] of records) {
    const language=locale.slice(0,2);
    const ready=(rows,initial=true)=>medTemplatesReady(c,language,initial,async(ctx,path,...extra)=>{
      assert.equal(ctx,c);
      assert.equal(extra.length,0);
      assert.equal(path,accountId+"/message_templates?name_or_content=vyva_med_&fields=id,name,language,category,status,components&limit=100");
      return {data:rows};
    });
    const pair=data.filter(t=>t.language===locale);
    assert(await ready(data));
    assert(await ready([pair[1]],false));
    assert(!await ready([pair[1]]));
    assert(!await ready([pair[0]],false));
    assert(!await ready(null));
    for (const [i,t] of pair.entries()) {
      const body=message(market?"+34600000000":phone,{...input,language,timeZone:market?"Europe/Madrid":"Europe/Paris"},i?null:"nonce").template;
      assert.equal(body.language.code,locale);
      assert.equal(body.name,t.name);
      const changed=patch=>ready(data.map(row=>row===t?{...row,...patch}:row));
      assert(await changed({category:"UTILITY"}));
      assert.equal(await changed({category:"MARKETING"}),ids[4]===i);
      assert(!await ready([...data,t]));
      for(const bad of [{status:"PENDING"},{status:"REJECTED"},{category:"AUTHENTICATION"},
          {id:ids[(1-market)*2+i]},{id:undefined},{name:"other"},{language:"invalid"},{components:[]},
          {components:[{type:"BODY",text:"changed"},...t.components.slice(1)]}])
        assert(!await changed(bad));
      if(!i) assert(!await changed({components:[t.components[0],{type:"BUTTONS",buttons:t.components[1].buttons.toReversed()}]}));
    }
  }
}
assert(!await medTemplatesReady({route:{accountId:"unknown"}},"en",true,assert.fail));
console.log("Verified 20 Med templates on two accounts in five languages");
const at=s=>Date.parse(s+"Z");
const base={...input,start:"2026-03-28",times:["02:30"]};
assert.equal(nextMed(base,at("2026-03-28T15:00")),at("2026-03-30T00:30"));
assert.equal(nextMed(base,at("2026-10-25T00:31")),at("2026-10-26T01:30"));
assert.equal(nextMed({...base,days:"1",timeZone:"America/New_York"},at("2026-12-27T16:00")),at("2026-12-28T07:30"));
assert.equal(nextMed({...base,interval:3},at("2026-03-28T15:00")),at("2026-03-31T00:30"));
const db=new PGlite();
await db.exec(await readFile(new URL("consumer-trial.sql",import.meta.url),"utf8"));
await db.exec("create table communications_log(id uuid primary key,channel text,recipient text,purpose text,status text,metadata jsonb)");
const route={accountId:"account",prefix:"+33",phoneId:"test",line:"test-line"},now=Date.now();
let invite;
const p=medPlan({...input,firstName:"Camille",trialOffers:true},now);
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
const raw=Buffer.from(JSON.stringify(envelope)),secret="offline";
const sig="sha256="+createHmac("sha256",secret).update(raw).digest("hex");
assert(validHealthSignature(raw,sig,secret));
assert(!validHealthSignature(Buffer.concat([raw,Buffer.from(" ")]),sig,secret));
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
assert.equal((await db.query("select * from vyva_private.med_trial")).rows.length,0);
let acknowledgements=0;
const confirm=()=>store.receive(db,key,route,verified,text=>{
  assert.match(text,/Fin de l’essai VYVA/);acknowledgements++;
},now);
await Promise.all([confirm(),confirm()]);
assert.equal(acknowledgements,1);
const record=await read();
assert(record.active.trial && !record.pending);
assert(!JSON.stringify(record).includes(phone));
await receive(m);
assert.deepEqual(await read(),record);
assert.equal((await db.query("select * from vyva_private.consumer_trial")).rows.length,1);
process.env.B2C_PUBLIC_TRIAL="true";
const shared = await activateTrial(db,phone,now+60000);
assert.equal(shared.trial,record.active.trial); assert.equal(shared.trialEndsAt,record.active.trialEndsAt);
for(let i=0;i<50;i++) assert(await reserve(db,shared,phone,"other:"+i));
assert(!await reserve(db,shared,phone,"other:51"));
assert(!await reserveMed(db,{...record.active,trial:"wrong"},phone,record.active.due));
let sends=0;
const deps={db,key,routeFor:()=>({route}),eligible:async()=>true,
  send:async(c,b)=>{assert.equal(b.template.name,names[1]);sends++;return "wamid.reminder"},clock:()=>record.active.due};
const fire=(metadata,extra={})=>dispatchMed({id,metadata},{...deps,...extra});
await Promise.all([fire(record),fire(record)]);
assert.equal(sends,1);
const status = async (state,r=route,recipient=phone) => {
  const value=envelope.entry[0].changes[0].value;
  value.statuses=[{status:state,id:"wamid.reminder",timestamp:String(Math.floor(now/1000)),
    recipient_id:recipient.slice(1),errors:[{code:131049,title:"private"}]}];
  const [event]=healthDeliveryStatuses(envelope,route.phoneId,"account");
  await medReceipt(db,r,event);
};
const delivery=async()=> (await db.query("select * from vyva_private.med_delivery where kind='reminder'")).rows[0];
await status("read",{...route,accountId:"wrong"});
await status("read",route,"+33600000001");
assert.equal((await delivery()).state,"accepted");
await status("sent"); await status("failed");await status("sent");
assert.equal((await delivery()).state,"failed");
assert.equal((await delivery()).error_code,131049);
await status("delivered");await status("read");await status("failed");
assert.equal((await delivery()).state,"read");
assert(!JSON.stringify(await delivery()).includes("private"));
const second=await read();
await fire(second,{clock:()=>second.active.due,eligible:async()=>false});
const third=await read();
assert.equal(third.active.outcome,"blocked");
await fire(third,{clock:()=>third.active.due+60000});
assert.equal((await read()).active.outcome,"missed");
assert.equal(sends,1);

const later=now+65000;
const req=async(t,n)=>store.request(db,key,route,phone,{...p,times:["09:10"]},
  async body=>{invite=body;return "wamid."+n},t);
const btn=(t,n,i)=>({...m,receivedAt:new Date(t).toISOString(),replyTo:"wamid."+n,
  payload:invite.template.components[i].parameters[0].payload});
assert.deepEqual((await Promise.all([req(later,2),req(later,3)])).sort(),[false,true]);
const parent=(await read()).pending.parent.split(".")[1];
const before=(await read()).active;
await store.receive(db,key,route,btn(later,parent,2),()=>{},later);
assert.deepEqual((await read()).active,before);
await req(later+65000,4);
await store.receive(db,key,route,btn(later+65000,4,1),()=>{},later+65000);
assert.equal((await read()).active.trialEndsAt,record.active.trialEndsAt);
assert.deepEqual((await read()).active.times,["09:10"]);
await store.receive(db,key,route,{...m,type:"text",text:"STOP MED",payload:null,
  receivedAt:new Date(later+66000).toISOString()},()=>{},later+66000);
assert(!(await read()).active);
await fire(record);
assert.equal(sends,1);
await req(later+130000,5);
await store.receive(db,key,route,btn(later+130000,5,1),()=>{},later+130000);
const resumed=(await read()).active;
assert.equal(resumed.trialEndsAt,record.active.trialEndsAt);
assert.equal((await db.query("select reminders from vyva_private.med_trial")).rows[0].reminders,1);
const [warning]=await maintainMed(db,resumed.trialEndsAt-86400000);
assert.equal(warning.kind,"ending");
assert.match(warning.draft,/demain/);
assert.deepEqual(await maintainMed(db,resumed.trialEndsAt-86000000),[]);
assert.equal((await read()).medEndingAt,resumed.trialEndsAt);
assert.match((await maintainMed(db,resumed.trialEndsAt))[0].draft,/terminé/);
assert(!(await read()).active);
assert.equal((await read()).medEndedAt,resumed.trialEndsAt);
assert(!await reserveMed(db,{...resumed,due:resumed.trialEndsAt},phone,resumed.trialEndsAt));
await db.query("update vyva_private.med_trial set ends_at=clock_timestamp()-interval '1 second'");
assert.equal(await activateMed(db,phone,now+60000,p),null);

const alt="+34600000000";
const trial=await activateMed(db,alt,now+1000,{timeZone:"UTC"});
const slot=async due=>reserveMed(db,{...trial,due},alt,due);
const first=Math.ceil((now+1000)/86400000)*86400000;
for(let d=0;d<7;d++){
  const t=first+d*86400000;
  assert.equal((await Promise.all([slot(t),slot(t)])).filter(Boolean).length,1);
  for(let i=1;i<4;i++)assert(await slot(t+i));
  assert(!await slot(t+4));
}
assert(!await slot(now+100));
assert.equal(await activateMed(db,alt,now+60000,p),null);
const other=await activateTrial(db,alt,now+60000);
assert(await reserve(db,other,alt,"brain:1"));
assert(!await canBookMed(db,alt,now+60000));
assert(!await canBookMed(db,phone,now+60000));
assert(await canBookMed(db,"+33600000002",now+60000));
assert.equal((await db.query("select * from vyva_private.med_trial")).rows.length,2);
await assert.rejects(tracked(db,route,phone,"reminder",{},async()=>{throw Error("timeout")}),/timeout/);
assert.equal((await db.query("select * from vyva_private.med_delivery where state='unknown'")).rows.length,1);
await tracked(db,route,phone,"reminder",{},async body=>{
  await medReceipt(db,route,{callback:body.biz_opaque_callback_data,recipient:phone,
    id:"wamid.early",status:"delivered",errors:[]});
  return "wamid.early";
});
assert.equal((await db.query("select * from vyva_private.med_delivery where state='delivered'")).rows.length,1);
await db.query("update vyva_private.med_delivery set changed_at=clock_timestamp()-interval '25 hours'");
await maintainMed(db);
assert.equal((await db.query("select * from vyva_private.med_delivery where state='accepted'")).rows.length,0);
// Exercise a signed button and a due reminder for every sender/locale pair.
for (const [market,accountId] of ["1851759699426948","1154439700568227"].entries()) {
  const prefix=market?"+34":"+33", zone=market?"Europe/Madrid":"Europe/Paris";
  const sender={prefix,accountId,phoneId:"test"+market,line:"sender"+market};
  for (const [i,[locale]] of records.entries()) {
    const number=prefix+"61000000"+i;
    const plan=medPlan({...input,phone:number,timeZone:zone,language:locale.slice(0,2)});
    let payload;
    const parent="wamid.schedule"+market+i;
    const {id}=store.owner(key,number);
    await store.request(db,key,sender,number,plan,async body=>{
      assert.equal(body.template.language.code,locale);
      payload=body.template.components[1].parameters[0].payload;
      return parent;
    },now);
    const raw=Buffer.from(JSON.stringify({object:"whatsapp_business_account",entry:[{id:accountId,
      changes:[{field:"messages",value:{metadata:{phone_number_id:sender.phoneId},messages:[
        {id:"wamid.button",from:number.slice(1),timestamp:String(Math.floor(now/1000)),context:{id:parent},
          type:"button",button:{payload}}
      ]}}]}]}));
    const signature="sha256="+createHmac("sha256",secret).update(raw).digest("hex");
    assert(validHealthSignature(raw,signature,secret));
    const [tap]=healthInboundMessages(JSON.parse(raw),sender.phoneId,accountId);
    let replies=0;
    const rollback={transaction:fn=>db.transaction(async tx=>{await fn(tx);throw Error("commit failure")})};
    await assert.rejects(store.receive(rollback,key,sender,tap,assert.fail,now),/commit failure/);
    assert(!(await store.read(db,id)).active);
    await store.receive(db,key,sender,tap,body=>{
      assert(body.startsWith(copy[plan.language][4]));replies++;
    },now);
    assert.equal(replies,1);
    const metadata=await store.read(db,id);
    let sent=0;
    await dispatchMed({id,metadata},{db,key,routeFor:()=>({route:sender}),eligible:async()=>true,
      clock:()=>metadata.active.due,send:async(c,body)=>{
        assert.equal(body.to,number.slice(1));
        assert.equal(body.template.language.code,locale);
        assert.equal(body.template.name,names[1]);
        sent++;
        return "wamid.due"+market+i;
      }});
    assert.equal(sent,1);
    await store.receive(db,key,sender,{...tap,type:"text",text:"STOP MED",payload:null},()=>{},now);
    assert(!(await store.read(db,id)).active);
  }
}
await db.close();
console.log("Med trial checks passed");
