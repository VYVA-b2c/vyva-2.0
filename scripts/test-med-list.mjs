// Synthetic database and transport only.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { medPlan, nextMed, message, store } from "../server/lib/medReminder.mjs";
import { reveal } from "../server/lib/publicCheckin.mjs";
process.env.B2C_TRIAL_KEY="a".repeat(64);
const key="b".repeat(64),phone="+33600000000";
const first={name:"Fixture A",dosage:"Fixture dose",instructions:"Fixture note",days:"12345",times:["12:00","08:00"]};
const second={name:"Fixture B",dosage:"Fixture dose B",days:"1234567",times:["08:00","17:00"]};
const input={phone,language:"fr",timeZone:"Europe/Paris",consent:true,medicines:[first,second]};
for(const language of ["en","fr","es","pt","de"])for(const country of ["+33","+34"]){
  const at=Date.parse("2027-01-04T06:30Z");
  const plan=medPlan({...input,language,phone:country+"600000000",timeZone:country==="+33"?"Europe/Paris":"Europe/Madrid"},at);
  const due=nextMed(plan,at);
  assert.equal(due,Date.parse("2027-01-04T07:00Z"));
  assert.equal(nextMed(plan,due),Date.parse("2027-01-04T11:00Z"));
  assert.equal(nextMed(plan,Date.parse("2027-01-09T07:00Z")),Date.parse("2027-01-09T16:00Z"));
  for(const nonce of [null,"sample"])assert(!JSON.stringify(message(input.phone,plan,nonce)).includes("Fixture"));
}
for(const bad of [{name:" "},{dosage:""},{instructions:"x".repeat(321)},{times:["13:00","13:00"]},{paid:true},{days:"88"},{times:["25:00"]}]){
  assert(!medPlan({...input,medicines:[{...first,...bad}]}));
}
const six={...first,times:["01:00","04:00","09:00","11:30","13:30","23:00"]};
assert(!medPlan({...input,medicines:[six]}));
assert(medPlan({...input,medicines:[six]},Date.now(),true));
assert(!medPlan({...input,medicines:[{...six,times:[...six.times,"22:30"]}]},Date.now(),true));
assert(!medPlan({...input,medicines:[]}));
assert(!medPlan({...input,paid:true}));
const db=new PGlite();
await db.exec(await readFile(new URL("consumer-trial.sql",import.meta.url),"utf8"));
await db.exec("create table communications_log(id uuid primary key,channel text,recipient text,purpose text,status text,metadata jsonb)");
const route={accountId:"account",prefix:"+33",phoneId:"test",line:"test-line"},now=Date.now();

const plan=medPlan(input,now);
let invite;
assert(await store.request(db,key,route,phone,plan,async b=>{invite=b;return "wamid.example"},now));
const {id}=store.owner(key,phone);
const read=()=>store.read(db,id);
assert(!JSON.stringify([invite,await read()]).includes("Fixture"));
const m={from:phone,receivedAt:new Date(now).toISOString(),replyTo:"wamid.example",
  payload:invite.template.components[1].parameters[0].payload,type:"button"};
await store.receive(db,key,route,m,async reply=>assert(!reply.includes("Fixture")),now);
const record=await read();
assert(!JSON.stringify(record).includes("Fixture"));
assert.equal(record.active.schedules.length,2);
assert.equal(JSON.parse(reveal(key,record.active.sealedMedicines))[0].instructions,"Fixture note");
await store.receive(db,key,route,{...m,type:"text",text:"STOP MED",payload:null},async()=>{},now);
assert(!(await read()).active);
await db.close();
console.log("Medicine list, account limits, merged slots, privacy, confirmation and STOP passed");
