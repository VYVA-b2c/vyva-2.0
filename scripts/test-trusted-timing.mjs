// Offline release review. Run with node scripts/test-trusted-timing.mjs
import assert from "node:assert/strict";
import {PGlite} from "@electric-sql/pglite";
import {randomUUID} from "node:crypto";
import {deliverAlerts} from "../server/lib/trustedCheckin.mjs";
import {receive,protect,reveal,purpose} from "../server/lib/publicCheckin.mjs";

const db=new PGlite();
await db.exec("create table communications_log(id uuid primary key,purpose text,metadata jsonb)");
const key="a".repeat(64),route={phoneId:"test",line:"mock"};
const start=Date.UTC(2032,2,27,9),wait=300000,ttl=120000;
const contact={nom:"Ana",numero:"+34600000001",quand:"un",canal:"les_deux",accord:"oui",autorisation:"oui"};

async function review(name){
  const token=randomUUID(),id=randomUUID(),legs=[];
  let now=start;
  const p={sender:route.phoneId,line:route.line,channel:"phone",consent:true,language:"fr",phase:"active",
    receipt:randomUUID(),number:protect(key,"+34600000000"),trusted:protect(key,JSON.stringify(contact)),
    alert:{token,stage:"whatsapp",at:start}};
  await db.exec("delete from communications_log");
  await db.query("insert into communications_log values ($1,$2,$3)",[id,purpose,JSON.stringify(p)]);
  const read=async()=> (await db.query("select metadata from communications_log")).rows[0].metadata.alert;
  const ack=(edits={},r=route)=>receive(db,key,r,{type:"button",text:"Bien reçu",from:contact.numero,
    replyTo:"wamid.match",payload:"weekly:trusted:"+token,receivedAt:new Date(now).toISOString(),id:randomUUID(),...edits},
    async()=>true,async()=>assert.fail("Unexpected reply"),now);
  const wrapped={query:async(sql,args)=>{
    const result=await db.query(sql,args);
    if(args.length===5&&sql.includes("jsonb_set")&&result.rows.length&&JSON.parse(args[3]).stage==="claimed"&&JSON.parse(args[3]).leg==="phone"){
      if(name==="ack-after-claim")await ack();
      if(name==="clock-crosses-expiry")now+=ttl+1;
      if(name==="cancel-after-claim")await db.query("update communications_log set metadata=jsonb_set(metadata,'{phase}','\"stopped\"')");
      if(name==="replace-after-claim")await db.query("update communications_log set metadata=jsonb_set(metadata,'{receipt}','\"new\"')");
    }
    if(name==="slow-gate"&&sql.includes("between $12")&&result.rows.length&&now>start)now+=ttl+1;
    return result;
  }};
  const ready=async(to,lang,leg)=>{
    if(leg==="phone"&&name==="ack-before-claim")await ack();
    if(name==="policy-withdrawn"&&leg==="phone")return false;
    return true;
  };
  const send=async(to,language,leg,t)=>{
    assert.equal(t,token);assert.equal(to,contact.numero);
    legs.push([leg,now-start]);
    if(leg==="phone")return "mock-conversation";
    if(name==="early-ack"){
      await ack({replyTo:"wamid.other"});await Promise.all([ack(),ack()]);
      assert(!JSON.stringify(await read()).includes("wamid."));
    }
    if(name==="early-wrong"){
      await ack({replyTo:"wamid.other"});await ack({from:"+34600000002"});
      await ack({}, {...route,line:"wrong"});
    }
    if(name==="rejected")throw Error("mock rejection");
    if(name==="no-id")return;
    if(name==="slow-accept")now+=15000;
    return "wamid.match";
  };
  const tick=()=>deliverAlerts(wrapped,purpose,key,route,reveal,ready,send,()=>now);
  if(name==="stale-whatsapp")now+=ttl+1;
  await Promise.all([tick(),tick()]);
  const accepted=now;
  // There is no delivery-status input to deliverAlerts. Model provider-side
  // delivery separately from acceptance, without synthesizing an acknowledgement.
  const deliveredAt=name==="late"?accepted+wait+30000:name==="failed-after-id"?Infinity:accepted;
  if(name==="mismatch"){
    await ack({from:"+34600000002"});await ack({replyTo:"wamid.other"});
    await ack({payload:"weekly:trusted:"+randomUUID()});await ack({text:"Received"});
    await ack({}, {...route,phoneId:"other"});await ack({}, {...route,line:"other"});
    assert.equal((await read()).stage,"phone");
  }
  now=accepted+wait-1;
  await tick();
  assert(!legs.some(([leg])=>leg==="phone"));
  now=accepted+wait;
  if(name==="stale-phone")now+=ttl+1;
  if(name==="last-valid-tick")now+=ttl;
  if(name==="ack-at-deadline")await ack();
  await Promise.all([tick(),tick()]);
  await tick();
  if(name==="policy-withdrawn"){now+=ttl+1;await tick()}
  const calls=legs.filter(([leg])=>leg==="phone");
  assert(calls.length<=1);assert(legs.filter(([leg])=>leg==="whatsapp").length<=1);
  const final=await read();
  if(["late","failed-after-id","slow-accept","mismatch","early-wrong","last-valid-tick"].includes(name)){
    assert.equal(calls.length,1,name);
    assert.equal(final.stage,"accepted");
    assert.equal(final.whatsappAcceptedAt,accepted);
    assert.equal(start+calls[0][1],accepted+wait+(name==="last-valid-tick"?ttl:0));
    if(name==="late"||name==="failed-after-id")assert(start+calls[0][1]<deliveredAt);
  }else{
    assert.equal(calls.length,0,name);
    if(["rejected","no-id"].includes(name))assert.equal(final.stage,"unconfirmed");
    else if(name.startsWith("stale-")||["clock-crosses-expiry","slow-gate","policy-withdrawn"].includes(name)){
      assert.equal(final.stage,"expired");assert(final.endedAt>final.at+ttl);
      assert.equal(final.leg,name==="stale-whatsapp"?"whatsapp":"phone");
    }else if(name.includes("ack"))assert.equal(final,undefined);
  }
  console.log("PASS",name);
}
try{
  for(const name of ["policy-withdrawn","early-wrong","cancel-after-claim","replace-after-claim","slow-gate","slow-accept","late","failed-after-id","rejected","no-id","mismatch","early-ack","ack-at-deadline",
    "ack-before-claim","ack-after-claim","last-valid-tick","stale-whatsapp","stale-phone","clock-crosses-expiry"])await review(name);
}finally{await db.close()}
