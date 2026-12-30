import assert from "node:assert/strict";
import {medPlan,nextMed} from "../server/lib/medReminder.mjs";

const now = Date.parse("2026-12-30T10:00Z");
const base = {phone:"+34600000000",language:"en",timeZone:"Europe/Madrid",consent:true};
const common = {name:"Test",dosage:"Test",times:["09:00"]};
const plan = (...rows) => medPlan({...base,medicines:rows.map(row=>({...common,...row}))},now);
const daily = {days:"1234567",start:"2027-01-01"};
const p = plan(daily,{days:"1",start:"2027-01-02"},{interval:2,start:"2026-12-31"});
const next = (i,at=now) => nextMed({...p.schedules[i],timeZone:p.timeZone},at);
assert.equal(next(0),Date.parse("2027-01-01T08:00Z"));
assert.equal(next(1),Date.parse("2027-01-04T08:00Z"));
assert.equal(next(2),Date.parse("2026-12-31T08:00Z"));
assert.equal(next(2,Date.parse("2026-12-31T09:00Z")),Date.parse("2027-01-02T08:00Z"));
assert.equal(nextMed(p,now),next(2));
assert.equal(plan({days:"1234567"}).schedules[0].start,"2026-12-30");
for (const start of ["2026-12-29","2027-02-31","2027-01-12","",null]) {
  assert.equal(plan(daily,{...daily,start}),undefined);
}
assert.equal(plan({interval:2}),undefined);
assert.equal(medPlan({...base,...daily,times:common.times},now),undefined);
console.log("Per-medicine reminder dates passed");
