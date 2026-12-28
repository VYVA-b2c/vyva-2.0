import assert from "node:assert/strict";
import {checkinMarket,invite,receive,schedule,inviteBody,readyInvite,inviteName} from "../server/lib/publicCheckin.mjs";
const input={consent:true,phone:"+34600000000",days:[7,1],time:"00:00",retries:0,delay:0,channel:"whatsapp",language:"fr"};
for(const [language,code,buttons] of [["fr","fr",["Confirmer","Annuler"]],["es","es",["Confirmar","Cancelar"]],["en","en",["Confirm","Cancel"]],["de","de",["Bestätigen","Abbrechen"]],["pt","pt_PT",["Confirmar","Cancelar"]]]){
  const t={name:inviteName,language:code,status:"APPROVED",category:"UTILITY",components:[{type:"BUTTONS",buttons:buttons.map(text=>({type:"QUICK_REPLY",text}))}]};
  assert(readyInvite(t,language));
  assert(!readyInvite({...t,category:"MARKETING"},language));
  assert(!readyInvite({...t,status:"PENDING"},language));
  const options=["phone","whatsapp"].map(channel=>inviteBody(input.phone,schedule({...input,channel,language}),"unique").template);
  for(const item of options){
    assert.equal(item.language.code,code);
    assert.equal(item.components[0].parameters[2].text,input.time);
    assert.equal(item.components[1].parameters[0].payload,"weekly:unique:yes");
    assert.equal(item.components[2].parameters[0].payload,"weekly:unique:no");
  }
  assert.notEqual(options[0].components[0].parameters[0].text,options[1].components[0].parameters[0].text);
}
for(const bad of [{language:"xx"},{consent:false},{channel:""},{days:[]},{time:"24:00"},{retries:1,delay:10},{phone:""}])assert.equal(schedule({...input,...bad}),undefined);
assert.equal(schedule({...input,channel:"phone",retries:2,delay:10}).retries,2);

for(const phone of ["+330612345678","+33123","+335000000000","+34200000000","+447700900000","0033612345678",null]){
  assert.equal(schedule({...input,phone}),undefined);
}
for(const [phone,country] of [["+33612345678","FR"],["+33123456789","FR"],["+34600000000","ES"]]){
  assert.equal(checkinMarket(phone),country);
  for(const language of ["en","es","fr","de","pt"])for(const channel of ["phone","whatsapp"]){
    const p=schedule({...input,phone,language,channel,timeZone:"Europe/Madrid"});
    assert.equal(p.language,language);
    assert.equal(inviteBody(phone,p,"test").to,phone.slice(1));
  }
}
if(process.argv.includes("--db")){
  const db=new (await import("@electric-sql/pglite")).PGlite();
  await db.exec("create table communications_log(id uuid primary key,channel text,recipient text,purpose text,status text,metadata jsonb)");
  const key="b".repeat(64),now=Date.now();
  const fr={country:"FR",phoneId:"france",line:"fr-line"},es={country:"ES",phoneId:"spain",line:"es-line"};
  for(const [phone,route,other] of [["+33612345678",fr,es],[input.phone,es,fr]]){
    const plan=schedule({...input,phone});
    await assert.rejects(invite(db,key,other,phone,plan,assert.fail,now),/market mismatch/);
    let payload;
    const replyTo="wamid."+route.country;
    await invite(db,key,route,phone,plan,async body=>{
      payload=body.template.components[1].parameters[0].payload;
      return replyTo;
    },now);
    const m={id:replyTo+".answer",from:phone,replyTo,text:"Confirmer",type:"button",payload,receivedAt:new Date(now).toISOString()};
    await receive(db,key,other,m,assert.fail,assert.fail,now);
    await receive(db,key,route,m,async()=>true,async()=>{},now);
    const active=await db.query("select metadata from communications_log where metadata->>'phase'='active' and metadata->>'sender'=$1",[route.phoneId]);
    assert.equal(active.rows.length,1);
    assert.equal(active.rows[0].metadata.line,route.line);
  }
  await db.close();
}
