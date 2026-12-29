import { handleAccountMed } from "../server/routes/accountMed.mjs";
// Disposable Postgres only. No Stripe, Meta or live scheduler.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { bindPaid, paidOwner, paidRevision, stillPaid, sameOwner } from "../server/lib/medPaid.mjs";
import { store, medPlan, dispatchMed, maintainMed } from "../server/lib/medReminder.mjs";
import { activateMed, canBookMed } from "../server/lib/medTrial.mjs";
const db=new PGlite();
await db.exec(await readFile(new URL("consumer-trial.sql",import.meta.url),"utf8"));
await db.exec(`
create table communications_log(id uuid primary key,channel text,recipient text,purpose text,status text,metadata jsonb);
create table users(id text,active_profile_id text);
create table profiles(id text,account_status text,disabled_at timestamptz,whatsapp_number text,phone_number text,
  subscription_status text,subscription_tier text,stripe_subscription_id text);
create table profile_memberships(user_id text,profile_id text,role text,status text);
create table vyva_package_checkouts(account_id text,profile_id text,status text,subscription_id text);
create table vyva_package_periods(profile_id text,subscription_id text,plan_id text,period_start timestamptz,period_end timestamptz);
insert into users values('account','profile');
insert into profiles values('profile','enabled',null,'+34 600 000 000','+33600000000','active','essential','sub_test');
insert into profile_memberships values('account','profile','elder','active');
insert into vyva_package_checkouts values('account','profile','paid','sub_test');
insert into vyva_package_periods values('profile','sub_test','essential',now()-interval '1 day',now()+interval '29 days');
`);
const key="a".repeat(64),phone="+34600000000",now=Date.now();
process.env.B2C_TRIAL_KEY="b".repeat(64);
const lookup=()=>paidOwner(db,"account","profile");
const route={phoneId:"test",line:"test-line",accountId:"test-account"};
const owner=await lookup();
const {accountBooking}=await import("../server/lib/consumerTrial.mjs");
for (const tier of ["essential","plus","premium"]) {
  await db.query("update profiles set subscription_tier=$1",[tier]);
  await db.query("update vyva_package_periods set plan_id=$1",[tier]);
  assert((await accountBooking(db,"account","profile","+33600000000")).subscriber);
}
await db.exec("update profiles set subscription_tier='essential';update vyva_package_periods set plan_id='essential'");
assert.equal(owner.phone,phone);
assert.equal(await paidOwner(db,"wrong","profile"),null);
assert.equal(await paidOwner(db,"account","other"),null);
for(const tier of ["essential","plus","premium","free","trial","unknown"]){
  await db.query("update profiles set subscription_tier=$1",[tier]);
  await db.query("update vyva_package_periods set plan_id=$1",[tier]);
  assert.equal(!!await lookup(),["essential","plus","premium"].includes(tier));
}
await db.exec("update profiles set subscription_tier='plus';update vyva_package_periods set plan_id='plus'");
for(const change of [
  "users set active_profile_id=null","profile_memberships set role='carer'",
  "profile_memberships set status='revoked'","profiles set disabled_at=now()",
  "profiles set account_status='disabled'","profiles set subscription_status='past_due'",
  "profiles set subscription_status='cancelled'","profiles set subscription_status='trial'",
  "profiles set stripe_subscription_id='other'","vyva_package_checkouts set account_id='other'",
  "vyva_package_checkouts set status='pending'","vyva_package_periods set plan_id='different'",
  "vyva_package_periods set period_end=now()","vyva_package_periods set period_start=now()+interval '1 day'"
]){
  await db.exec("begin;update "+change);
  assert.equal(await lookup(),null,change);
  await db.exec("rollback");
}
const input={phone,language:"en",timeZone:"Europe/Madrid",days:"1234567",times:["10:00","16:00"],consent:true};
const plan=medPlan(input,now);
const paid=bindPaid(key,owner,plan);
assert.equal(medPlan({...input,paid:paid.paid}),undefined);
assert(!sameOwner(key,paid,bindPaid(key,{...owner,profile:"other"},plan)));
assert(!await stillPaid(db,key,"+33600000000",paid));
await db.exec("update profiles set whatsapp_number='+34600000001'");
assert.notEqual(paidRevision(key,owner),paidRevision(key,await lookup()));
assert(!await stillPaid(db,key,phone,paid));
await db.exec("update profiles set whatsapp_number='+34600000000'");
const {id}=store.owner(key,phone);
const read=()=>store.read(db,id);
let index=0;
async function request(p) {
  const t=now+(++index)*61000,replyTo="wamid.schedule"+index;
  let payload;
  assert(await store.request(db,key,route,phone,p,async b=>{
    payload=b.template.components[1].parameters[0].payload;
    return replyTo;
  },t));
  return async()=>{
    const replies=[];
    await store.receive(db,key,route,{from:phone,receivedAt:new Date(t).toISOString(),
      type:"button",payload,replyTo},text=>replies.push(text),t);
    return replies;
  };
}
await (await request(plan))();
assert((await read()).active.trial);
const confirm=await request(paid);
await db.exec("update profiles set subscription_status='past_due'");
assert.match((await confirm())[0],/could not be verified/);
assert((await read()).active.trial);
await db.exec("update profiles set subscription_status='active'");
await db.exec("update vyva_private.med_trial set reminders=28");
assert(!await canBookMed(db,phone,now+60000));
const upgrade=await request(paid);
assert.match((await upgrade())[0],/confirmed/);
assert.deepEqual(await upgrade(),[]);
const active=(await read()).active;
assert(active.paid && !active.trial && !active.trialEndsAt);
assert(!JSON.stringify(active).includes("sub_test"));
assert.deepEqual(await maintainMed(db,now+8*86400000),[]);
await (await request(plan))();
assert.deepEqual((await read()).active,active);
await (await request({...paid,times:["07:15"]}))();
assert.deepEqual((await read()).active.times,["07:15"]);
let sends=0;
const fire=async(metadata,eligible=async()=>true)=>dispatchMed({id,metadata},{db,key,
  routeFor:()=>({route}),eligible,clock:()=>metadata.active.due,send:async()=> "wamid.paid"+(++sends)});
await db.exec("update vyva_package_periods set period_end=now()+interval '60 days'");
const due=await read();
await Promise.all([fire(due),fire(due)]);
assert.equal(sends,1);
assert.equal((await db.query("select reminders from vyva_private.med_trial")).rows[0].reminders,28);
await assert.rejects(fire(await read(),async()=>{
  await db.exec("update profiles set subscription_status='cancelled'");
  return true;
}),/subscription changed/);
await fire(await read());
assert.equal(sends,1);
assert(!(await read()).active);
assert(!await activateMed(db,phone,now+60000,plan));
await db.exec("update profiles set subscription_status='active'");
await (await request(paid))();
await store.receive(db,key,route,{from:phone,type:"text",text:"STOP MED",
  receivedAt:new Date(now+index*61000).toISOString()},()=>{},now+index*61000);
assert(!(await read()).active);
await db.exec('delete from communications_log');
// Actual account handler, with an in-memory pool and fake delivery adapter.
const accountRequest=async(method,body,options={},enabled=()=>true)=>{
  const req={method,body,user:{id:"account",authProvider:"test"},get:()=>"profile",is:()=>true,...options};
  const res={code:200,set(){},status(code){this.code=code;return this},
    sendStatus(code){this.code=code},json(value){this.value=value}};
  await handleAccountMed(req,res,{pool:db,key:()=>key,enabled,
    forPhone:()=>({route,key}),eligible:async()=>true,send:async(c,b)=>{
      assert.equal(b.to,phone.slice(1));return "wamid.account";
    }});
  return res;
};
process.env.ACCOUNT_ACTIVITIES_ENABLED="false";
assert.equal((await accountRequest("GET")).code,404);
process.env.ACCOUNT_ACTIVITIES_ENABLED="true";
assert.equal((await accountRequest("GET",null,{user:null})).code,401);
assert.equal((await accountRequest("GET",null,{get:()=>"wrong"})).code,403);
const {value:access}=await accountRequest("GET");
assert.deepEqual(access,{deliveryEnabled:true,lastFour:"0000",revision:paidRevision(key,owner)});
const body={...input,revision:access.revision};
delete body.phone;
const off=()=>false;
const spainOnly=phone=>phone==="+34600000000";
assert.deepEqual((await accountRequest("GET",null,{},spainOnly)).value,access);
await db.exec("update profiles set whatsapp_number='+33600000000'");
assert.deepEqual((await accountRequest("GET",null,{},spainOnly)).value,{deliveryEnabled:false,needsPhone:false});
assert.equal((await accountRequest("POST",body,{},spainOnly)).code,503);
await db.exec("update profiles set whatsapp_number='+34600000000'");
assert.deepEqual((await accountRequest("GET",null,{},off)).value,{deliveryEnabled:false,needsPhone:false});
assert.equal((await accountRequest("GET",null,{get:()=>"other"},off)).code,403);
assert.equal((await accountRequest("POST",body,{},off)).code,503);
let gate=0;
assert.equal((await accountRequest("POST",body,{},()=>++gate===1)).code,503);
await db.exec("update profiles set whatsapp_number=null,phone_number=null");
assert.deepEqual((await accountRequest("GET")).value,{deliveryEnabled:false,needsPhone:true});
assert.equal((await accountRequest("POST",body)).code,503);
assert.equal(await paidOwner(db,"account","profile"),null);
await db.exec("update profiles set whatsapp_number='+34600000000',phone_number='+33600000000'");
assert.equal((await db.query("select count(*)::int as n from communications_log")).rows[0].n,0);
for (const extra of [{phone:"+33600000000"},{profile:"other"},{paid:true},{consent:false},{dose:"private"}])
  assert.equal((await accountRequest("POST",{...body,...extra})).code,400);
assert.equal((await accountRequest("POST",{...body,revision:"stale"})).code,409);
await db.exec("update profiles set whatsapp_number='+34600000001'");
assert.equal((await accountRequest("POST",body)).code,409);
await db.exec("update profiles set whatsapp_number='+34600000000'");
assert.deepEqual((await accountRequest("POST",body)).value,{status:"pending"});
assert.equal((await accountRequest("POST",body)).code,429);
assert(!(await read()).active);
const legacy={active:{...active,paid:undefined,subscriber:{actor:"account",profile:"profile"}}};
await db.query("update communications_log set metadata=$1",[JSON.stringify(legacy)]);
await fire(legacy);
assert.equal((await read()).active.outcome,"reconfirm");
assert.equal(sends,1);
await db.close();
console.log("Paid Med Manager membership, upgrade, renewal, cancellation and STOP checks passed");
