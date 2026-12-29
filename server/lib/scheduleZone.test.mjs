import { test } from "node:test";
import assert from "node:assert/strict";
import { validZone, localDay, weeklyDue, wallTime } from "./scheduleZone.mjs";
import { schedule, inviteBody, readyInvite } from "./publicCheckin.mjs";
import { plan, next } from "./brainSchedule.mjs";
import { wellnessPlan } from "./wellnessSchedule.mjs";

const now = Date.parse("2026-03-08T04:30Z");
const base = { consent:true, phone:"+34600000000", language:"fr", days:[7], time:"09:00",
  timeZone:"America/New_York", channel:"phone", retries:0, delay:0 };
test("DST folds fire once, gaps move forward by the actual gap",()=>{
  assert.equal(wallTime("2026-03-08","02:30",base.timeZone), Date.parse("2026-03-08T07:30Z"));
  assert.equal(wallTime("2026-10-04","02:15","Australia/Lord_Howe"), Date.parse("2026-10-03T15:45Z"));
  const autumn={...base,time:"01:30"};
  const first=weeklyDue(autumn, Date.parse("2026-11-01T04:00Z"));
  assert.equal(first, Date.parse("2026-11-01T05:30Z"));
  assert.equal(weeklyDue(autumn,first), Date.parse("2026-11-08T06:30Z"));
});
test("Paris legacy, non-hour offsets, local day and start boundaries",()=>{
  assert.equal(weeklyDue({...base,timeZone:undefined},now), Date.parse("2026-03-08T08:00Z"));
  assert.equal(weeklyDue({...base,timeZone:"Europe/Lisbon"},now),Date.parse("2026-03-08T09:00Z"));
  assert.equal(localDay(now,base.timeZone),"2026-03-07");
  assert.equal(wallTime("2026-01-01","09:00","Asia/Kathmandu"),Date.parse("2026-01-01T03:15Z"));
  const east={...base,start:"2026-03-15",end:"2026-03-15",timeZone:"Pacific/Kiritimati",time:"00:01"};
  const at=next(east,now);
  assert.equal(at,Date.parse("2026-03-14T10:01Z"));
  assert.equal(next(east,at),null);
});
test("all three plans keep the selected zone regardless of language and phone",()=>{
  const brain={...base,start:"2026-03-07",end:null,mode:"voice",games:["reverse_digits"],voiceLevel:2,touchLevel:null};
  const wellness={...base,mode:"voix",position:"assis",rythme:"doux",duree:"10",canal:"appel",
    tentatives:1,jours:"7",heure:base.time,debut:brain.start,fin:"sans_fin",jeux:["garden"]};
  for(const p of [schedule(base),plan(brain,now),wellnessPlan(wellness,now)]){
    assert.equal(p.timeZone,base.timeZone);
    assert.equal(weeklyDue(p,now),Date.parse("2026-03-08T13:00Z"));
  }
  for(const timeZone of ["PST","ABC/Invalid","+02:00",null,"",{}]){
    assert.equal(validZone(timeZone),false);
    assert.equal(schedule({...base,timeZone}),undefined);
    assert.equal(plan({...brain,timeZone},now),undefined);
    assert.equal(wellnessPlan({...wellness,timeZone},now),undefined);
  }
});
test("non-Paris invitations require approved Utility wording with a zoned time",()=>{
  const t=inviteBody(base.phone,base,"fictional").template;
  assert.equal(t.components[0].parameters[2].text,"09:00 (America/New_York)");
  const buttons={type:"BUTTONS",buttons:["Confirmer","Annuler"].map(text=>({type:"QUICK_REPLY",text}))};
  const template={name:t.name,language:"fr",category:"UTILITY",status:"APPROVED",
    components:[buttons,{type:"BODY",text:"{{1}} le {{2}} à {{3}}."}]};
  assert.ok(readyInvite(template,"fr",base.timeZone));
  assert.equal(readyInvite({...template,category:"MARKETING"},"fr",base.timeZone),false);
  template.components[1].text+=" (heure de Paris)";
  assert.equal(readyInvite(template,"fr",base.timeZone),false);
});

test("only the approved FR sender's exact Portuguese local confirmation may use Marketing",()=>{
  const route={country:"FR",accountId:"1851759699426948",phoneId:"1496194196912976"};
  const body={type:"BODY",text:"Pediu uma sessão semanal da VYVA por {{1}}, nos dias {{2}} às {{3}}. Confirme para ativar o plano."};
  const buttons={type:"BUTTONS",buttons:["Confirmar","Cancelar"].map(text=>({type:"QUICK_REPLY",text}))};
  const t={id:"1181993971366648",name:"vyva_weekly_local_v1",language:"pt_PT",
    category:"MARKETING",status:"APPROVED",components:[body,buttons]};
  const zone="Europe/Lisbon";
  assert.ok(readyInvite(t,"pt",zone,route));
  assert.ok(readyInvite({...t,category:"UTILITY"},"pt",zone));
  for(const other of [undefined,{...route,country:"ES"},{...route,accountId:"other"},{...route,phoneId:"other"}])
    assert.equal(readyInvite(t,"pt",zone,other),false);
  for(const change of [{id:undefined},{id:"other"},{language:"fr"},{status:"PENDING"},{status:"REJECTED"},
    {category:"OTHER"},{name:"vyva_weekly_confirm_v1"},{components:[{...body,text:body.text+"!"},buttons]},
    {components:[body,buttons,{type:"HEADER"}]},{components:[body,{...buttons,buttons:[]}]}])
    assert.equal(readyInvite({...t,...change},"pt",zone,route),false);
  for(const z of ["Europe/Paris","bad",undefined])
    assert.equal(readyInvite({...t,name:"vyva_weekly_confirm_v1"},"pt",z,route),false);
  assert.equal(readyInvite(t,"pt","bad",route),false);
  assert.equal(readyInvite(t,"fr",zone,route),false);
});
