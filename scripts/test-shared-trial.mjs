import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { activateTrial,medUsageId,reserve } from "../server/lib/consumerTrial.mjs";
import { activateMed,canBookMed,reserveMed } from "../server/lib/medTrial.mjs";
import { dueNotices,sendShared,dismissShared } from "../server/lib/sharedNotices.mjs";
import { registration,noticeIds } from "../server/lib/medNotices.mjs";
import { protect } from "../server/lib/publicCheckin.mjs";
process.env.B2C_PUBLIC_TRIAL="true";
process.env.B2C_TRIAL_KEY="a".repeat(64);
const db=new PGlite();
await db.exec(await readFile(new URL("consumer-trial.sql",import.meta.url),"utf8"));
await db.exec(`create table profiles(phone_number text,whatsapp_number text,subscription_tier text,
 subscription_status text,stripe_subscription_id text);
 create table communications_log(id text primary key,purpose text,metadata jsonb);`);
const day=86400000,key="b".repeat(64);
const first="+34600000001",due=Date.now()+60000;
await db.query("insert into vyva_private.med_trial(subject,zone,ends_at) values($1,'UTC',now()-interval '1 hour')",[medUsageId(first)]);
assert.equal(await activateTrial(db,first,due),null);
const second="+33600000002";
await activateTrial(db,second,due);
await db.exec("update vyva_private.consumer_trial set ends_at=now()+interval '2 hours' where ends_at>now()");
assert.equal(await canBookMed(db,second,due+day),false);
assert.equal(await activateMed(db,second,due+day,{timeZone:"UTC"}),null);
const late=await activateMed(db,second,due,{timeZone:"UTC"});
assert(late.trialEndsAt<due+2*3600000);
await db.exec("update vyva_private.consumer_trial set ends_at=now()-interval '1 minute'");
assert(!await reserveMed(db,{...late,due},second,due));
assert(!await reserve(db,late,second,"check:one"));
let count=0;
for(const [accountId,market] of Object.entries(noticeIds)){
  const prefix=accountId==="1154439700568227"?"+34":"+33";
  const route={accountId,prefix,line:"test",phoneId:"test"+prefix};
  for(const language of Object.keys(market)){
    const phone=prefix+"6100000"+String(++count).padStart(2,"0");
    const zone="Europe/Paris";
    const [a,b]=await Promise.all([activateTrial(db,phone,due),activateMed(db,phone,due,{timeZone:zone})]);
    assert.equal(a.trial,b.trial);
    assert.equal(a.trialEndsAt,b.trialEndsAt);
    assert(Math.abs(a.trialEndsAt-Date.now()-7*day)<10000);
    const plan={...a,timeZone:zone,number:protect(key,phone),sender:route.phoneId,line:route.line,
      trialOffers:true,sealedFirstName:protect(key,"Eva"),language,confirmed:Date.now()};
    await db.exec("truncate communications_log,profiles");
    for(const [i,name] of ["checkin_weekly","brain_weekly","wellness_weekly","med_reminder"].entries()){
      const metadata=i?{active:plan}:{...plan,phase:"active"};
      await db.query("insert into communications_log values($1,$2,$3)",[String(i),"vyva_b2c_"+name+"_v1",JSON.stringify(metadata)]);
    }
    for(const kind of ["ending","ended"]){
      const at=a.trialEndsAt-(kind==="ending"?day:0);
      const events=await dueNotices(db,at);
      assert.equal(events.length,4);
      const t={...registration(language,kind),id:market[language][kind],status:"APPROVED"};
      assert(!t.components[0].text.includes("Med Manager"));
      let sent=[];
      const deps={db,key,clock:()=>at,routeFor:()=>({route}),enabled:()=>true,optedOut:async()=>false,
        graph:async(_,path)=>{assert(path.startsWith(accountId+"/message_templates?name="+t.name+"&"));return {data:[t]}},
        send:async(_,body)=>{sent.push(body);return "wamid."+count+kind}};
      for(const tier of ["essential","plus","premium"]){
        await db.query("insert into profiles values(null,$1,$2,'active','sub_test')",[phone,tier]);
        assert(!await sendShared(events[0],{...deps,graph:assert.fail}));
        await db.exec("truncate profiles");
      }
      assert(!await sendShared(events[0],{...deps,enabled:()=>false}));
      assert(!await sendShared(events[0],{...deps,graph:async()=>({data:[{...t,status:"PENDING"}]})}));
      let stopped=false;
      assert(!await sendShared(events[0],{...deps,optedOut:async()=>stopped,graph:async()=>{stopped=true;return {data:[t]}}}));
      assert.equal(sent.length,0);
      await Promise.all([...events,...events].map(e=>sendShared(e,deps)));
      assert.equal(sent.length,1);
      assert.equal(sent[0].to,phone.slice(1));
      assert.equal((await dueNotices(db,at)).length,0);
      const payload=sent[0].template.components[1].parameters[0].payload;
      await dismissShared(db,route,{type:"button",payload,from:phone,replyTo:"wamid."+count+kind});
      const {rows}=await db.query("select claims from vyva_private.consumer_trial where subject=$1",[a.trial]);
      assert.equal(rows[0].claims["notice:"+kind].dismissed,true);
    }
  }
}
await db.close();
console.log("Shared trial, legacy expiry, consent, paid suppression, concurrent notices and dismissal passed in both markets and all five languages");
