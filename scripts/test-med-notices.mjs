// Offline only. Synthetic WhatsApp responses and a disposable Postgres database.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { healthInboundMessages } from "../server/lib/vyvaHealthInbound.ts";
import { medPlan, store, maintainMed, purpose } from "../server/lib/medReminder.mjs";
import { noticeIds, noticeRequest, registration, processNotice, plans } from "../server/lib/medNotices.mjs";
const db=new PGlite();
await db.exec(await readFile(new URL("consumer-trial.sql",import.meta.url),"utf8"));
await db.exec("create table communications_log(id uuid primary key,channel text,recipient text,purpose text,status text,metadata jsonb)");
const now=Date.now(),key="c".repeat(64),day=86400000;
process.env.B2C_TRIAL_KEY="d".repeat(64);
const input={times:["09:00"],days:"1234567",timeZone:"UTC",consent:true,language:"fr",phone:"+33600000000"};
for(const extra of [{firstName:"Ana"},{trialOffers:true},{firstName:"Ana",trialOffers:false},
  {firstName:"Ana\nLink",trialOffers:true},{trialOffers:"yes",firstName:"Ana"}])
  assert(!medPlan({...input,...extra}));
assert(!medPlan({...input,firstName:"Ana",trialOffers:true},now,true));
const seen=new Set();
let seq=0;
for(const [accountId,market] of Object.entries(noticeIds)){
  const prefix=accountId==="1154439700568227"?"+34":"+33";
  const route={prefix,accountId,phoneId:"test"+prefix,line:"line"+prefix};
  for(const [language,pair] of Object.entries(market)){
    const phone=prefix+"6100000"+String(++seq).padStart(2,"0");
    const plan=medPlan({...input,phone,language,trialOffers:true,firstName:"Sofía"},now);
    const {id}=store.owner(key,phone);
    const read=()=>store.read(db,id);
    let payload;
    const invitation="wamid.schedule"+seq;
    await store.request(db,key,route,phone,plan,async body=>{
      payload=body.template.components[1].parameters[0].payload;
      return invitation;
    },now);
    await store.receive(db,key,route,{from:phone,type:"button",payload,replyTo:invitation,
      receivedAt:new Date(now).toISOString()},()=>{},now);
    const active=(await read()).active;
    assert(!JSON.stringify(active).includes("Sofía"));
    for(const kind of ["ending","ended"]){
      const at=active.trialEndsAt-(kind==="ending"?day:0);
      const [event]=await maintainMed(db,at);
      assert.equal(event.kind,kind);
      assert.equal(event.send,false);
      assert.deepEqual(await maintainMed(db,at),[]);
      const approved={...registration(language,kind),id:pair[kind],status:"APPROVED"};
      assert.equal(approved.components[1].buttons[0].url,plans);
      assert.equal(plans,"https://v2.vyva.life/settings/subscription");
      assert.equal(approved.components[1].buttons[1].type,"QUICK_REPLY");
      assert.equal(event.draft,approved.components[0].text);
      assert(!seen.has(approved.id));
      seen.add(approved.id);
      for(const patch of [{status:"PENDING"},{status:"REJECTED"},{category:"UTILITY"},
        {id:"wrong"},{language:"wrong"},{components:[]}])
        assert.equal(noticeRequest(event,key,route,{...approved,...patch}),null);
      assert.equal(noticeRequest({...event,plan:{...active,trialOffers:false}},key,route,approved),null);
      assert.equal(noticeRequest({...event,plan:{...active,paid:true}},key,route,approved),null);
      if(kind==="ending")assert.equal(noticeRequest({...event,at:active.trialEndsAt},key,route,approved),null);
      const changed=structuredClone(approved);
      changed.components[1].buttons[0].url="https://example.invalid/";
      assert.equal(noticeRequest(event,key,route,changed),null);
      const receipt="wamid.example"+seq+kind;
      assert(!await processNotice(db,key,purpose,event,route,approved));
      let attempts=0;
      const attempt=()=>processNotice(db,key,purpose,event,route,approved,async body=>{
        attempts++;
        assert.equal(body.to,phone.slice(1));
        assert.equal(body.template.components[0].parameters[0].text,"Sofía");
        const button=body.template.components[1];
        assert.equal(button.index,"1");
        payload=button.parameters[0].payload;
        return receipt;
      });
      assert.deepEqual((await Promise.all([attempt(),attempt()])).sort(),[false,true]);
      assert.equal(attempts,1);
      assert(!await processNotice(db,key,purpose,event,route,approved,assert.fail));
      const [tap]=healthInboundMessages({object:"whatsapp_business_account",entry:[{id:accountId,
        changes:[{field:"messages",value:{metadata:{phone_number_id:route.phoneId},messages:[
          {type:"button",id:"wamid.synthetic",timestamp:String(Math.floor(at/1000)),from:phone.slice(1),
            context:{id:receipt},button:{payload,text:approved.components[1].buttons[1].text}}
        ]}}]}]},route.phoneId,accountId);
      const before=await read();
      const press=(msg,r=route)=>store.receive(db,key,r,msg,assert.fail,at);
      await press({...tap,replyTo:"wrong"});
      await press(tap,{...route,accountId:"wrong"});
      await press({...tap,from:"+33699999999"});
      assert.deepEqual(await read(),before);
      await press(tap);
      await press(tap);
      before["notice_"+kind].dismissed=true;
      assert.deepEqual(await read(),before);
      assert.equal(!!before.active,kind==="ending");
    }
  }
}
assert.equal(seen.size,20);
await db.close();
console.log("20 Med notice simulations passed. No live adapters.");
