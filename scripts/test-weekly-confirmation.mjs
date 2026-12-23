import assert from "node:assert/strict";
import {schedule,inviteBody,readyInvite,inviteName} from "../server/lib/publicCheckin.mjs";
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
