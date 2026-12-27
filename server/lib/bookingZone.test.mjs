import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { apply, initial, Denied } from '../memory/core/policy.mjs';
import { plan, next, owner } from './brainSchedule.mjs';
import { routeFor } from './privateAppointment.mjs';
import { inviteBody } from './publicCheckin.mjs';
import { bookingMemorySubject, openWhatsAppMedia, whatsappTemplate } from './brainWhatsAppSchedule.mjs';
import { bookingZone } from './scheduleZone.mjs';

const phone='+34600000000', key='a'.repeat(64), confirmed=123;
const { recipient }=owner(key,phone);
const subject=createHmac('sha256',key).update('brain-whatsapp-booking-v1:'+recipient+':123').digest('hex');
const env={B2C_CHECKIN_SCHEDULE_KEY:key,SCHEDULED_MEMORY_PILOT_SUBJECT:subject,SCHEDULED_MEMORY_ENABLED:'true'};
test('French booking on Spain sender keeps its zone and locale through the media request',async()=>{
 const route=routeFor(phone,{PRIVATE_CHECKIN_MARKET:'ES'},[{accountId:'1154439700568227',phoneId:'1415540394986232',tokenEnv:'META_VYVA_HEALTH_ACCESS_TOKEN'}]);
 assert.equal(route.country,'ES');
 for(const [timeZone,utc] of [['Europe/Madrid','07:00'],['America/New_York','13:00'],[undefined,'07:00']]){
  const now=Date.parse('2027-06-01T00:00Z');
  const p=plan({phone,language:'fr',channel:'whatsapp',whatsappVoiceCall:true,mode:'dual',timeZone,
    consent:true,start:'2027-06-01',end:null,days:[2],time:'09:00',retries:0,delay:0,
    games:['reverse_digits','face_name_match'],voiceLevel:2,touchLevel:2},now);
  assert.equal(next(p,now),Date.parse('2027-06-01T'+utc+'Z'));
  const t=inviteBody(phone,p,'fixture').template;
  assert.equal(t.language.code,'fr');
  assert.equal(t.name,timeZone?'vyva_weekly_local_v1':'vyva_weekly_confirm_v1');
  assert.equal(whatsappTemplate(p.mode,route.country),'vyva_b2c_brain_coach_dual_v1');
  const voiceScheduleZone=bookingZone(p);
  assert.equal(bookingZone({timeZone:null}),undefined);
  assert.equal(bookingZone({timeZone:'bad/zone'}),undefined);
  let seen;
  await openWhatsAppMedia({key,url:'https://offline.invalid'},{
    voiceScheduleZone,b2cSessionMode:p.mode,voiceProvider:{agentId:'fixture',versionId:'v1'},
    ...bookingMemorySubject(env,recipient,confirmed)
  },async(_,req)=>{
    seen=JSON.parse(req.body);
    return {ok:true,json:async()=>({...seen,sessionId:'a'.repeat(36),answer:'v=0'})};
  });
  assert.equal(seen.voiceScheduleZone,timeZone??'Europe/Paris');
  assert.equal(seen.memorySubject,subject);
 }
});
test('booking match alone never grants scheduled voice recall',()=>{
 const state={...initial(),status:'on'};
 const ctx={tenant:'consumer',profile:'fixture',role:'self',actor:'user',agent:'brain_coach',channel:'voice',audience:'private',scheduledSubject:subject};
 const links=[{tenant:'consumer',profile:'fixture',owner_account:'user',person:'p',alias:'owner'},
  {tenant:'scheduled_voice',owner_account:'user',profile:subject,person:'p',alias:'binding',verified_by:'verified-device',expires_at:new Date(Date.now()+60000).toISOString()}];
 const flags={scheduledVoice:true,pilotSubject:subject,agents:['brain_coach'],channels:['voice'],tenants:['consumer'],read:true};
 const recall=()=>apply(state,links,ctx,{op:'recall'},flags);
 const opt=enabled=>apply(state,links,{...ctx,agent:'dashboard',channel:'app'},{op:'scheduled_voice',enabled,version:2,revision:state.revision},flags);
 assert.throws(recall,Denied);
 opt(true);
 assert.doesNotThrow(recall);
 links[1].alias='other';assert.throws(recall,Denied);
 links[1].alias='binding';opt(false);assert.throws(recall,Denied);
});
