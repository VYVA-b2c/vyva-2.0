import assert from 'node:assert/strict';
import { guestReceipt, accountLink, consumeLink } from './serviceLink.mjs';
import { subject, accountBooking } from './consumerTrial.mjs';
import { createHmac } from 'node:crypto';

if(process.env.B2C_CHECKIN_SCHEDULE_KEY || process.env.B2C_TRIAL_KEY)throw Error('Run only in an empty environment');
Object.assign(process.env,{B2C_SERVICE_LINKS:'true',ACCOUNT_ACTIVITIES_ENABLED:'true',B2C_PUBLIC_TRIAL:'true',
  VERCEL_ENV:'production',B2C_CHECKIN_SCHEDULE_KEY:'a'.repeat(64),B2C_TRIAL_KEY:'b'.repeat(64)});
const tel='+34600000000', actor='synthetic', deadline=Date.now()+604800000;
const line={prefix:'+34',phoneId:'line'};
const names={brain:'brain_weekly',med:'med_reminder',wellness:'wellness_weekly',checkin:'checkin_weekly'};
const mac=s=>createHmac('sha256','a'.repeat(64)).update(s).digest('hex');
const fixture=(service,accountFirst=false)=>{
 const p={trial:subject(tel),trialEndsAt:deadline,sender:line.phoneId,confirmed:Date.now(),
   due:Date.now()+600000,receipt:'synthetic',phase:'active',consent:true};
 const owner={actor,profile:actor,phone:tel,login:tel};
 const state={owner:accountFirst?owner:null,conflict:false,records:new Map(),changes:0,active:false};
 const receipt=guestReceipt({get:()=> 'https://start.vyva.life',body:{phone:tel}},{locals:{}},p);
 assert.equal(receipt.linkCode.length,24);
 const baseline=JSON.stringify(p);
 const purpose='vyva_b2c_'+names[service]+'_v1';
 let gate=Promise.resolve();
 const pool={connect:async()=>{
   const before=gate;
   let release;
   gate=new Promise(resolve=>{release=resolve});
   await before;
   return {release,query:async(sql,params=[])=>{
     const [id,second,third,fourth,fifth]=params;
     const rows=(...r)=>({rows:r});
     if(['begin isolation level serializable','commit','rollback'].includes(sql))return rows();
     if(sql.includes('from users u join profiles')){
       assert.match(sql,/m.role='elder'/);assert.match(sql,/p.id=u.active_profile_id/);
       if(!state.owner || (id ? id!==actor||second!==actor : third!==tel))return rows();
       return rows(state.owner);
     }
     if(sql.includes('union all'))return state.conflict?rows({}):rows();
     if(sql.includes('vyva_b2c_weekly_invite_v1'))return state.newPending?rows({metadata:state.newPending}):rows();
     if(sql.startsWith('select metadata')){
       if(second===purpose){
         assert.equal(third,mac(purpose+tel));
         if(!state.active)return rows();
         return rows({metadata:service==='checkin'?p:{active:p,pending:state.newPending}});
       }
       assert.equal(second,'vyva_b2c_guest_link_v1');
       return state.records.has(id)?rows({metadata:state.records.get(id)}):rows();
     }
     if(sql.startsWith('select floor'))return rows({deadline:state.deadline??deadline});
     if(sql.startsWith('insert into communications_log')){
       assert.equal(third,'vyva_b2c_guest_link_v1');if(state.records.has(id))return rows();
       state.records.set(id,JSON.parse(fourth));state.changes++;return rows({id});
     }
     if(sql.startsWith('update communications_log')){
       assert.equal(second,'vyva_b2c_guest_link_v1');
       assert.deepEqual(JSON.parse(fifth),state.records.get(id));
       state.records.set(id,JSON.parse(fourth));state.changes++;return rows({id});
     }
     throw Error('Unexpected storage operation');
   }};
 }};
 const request=async(action='begin',overrides={},user=actor,profile=actor)=>{
   const req={user:{id:user,authProvider:'password'},get:k=>k==='origin'?'https://v2.vyva.life':profile,
     is:()=>true,body:{action,service,code:receipt.linkCode,self:true,...overrides}};
   const res={set(){},json:x=>x,sendStatus:x=>x};
   return accountLink(req,res,pool);
 };
 const inbound=(text,extra={},route=line)=>consumeLink(pool,route,{text,type:'text',receivedAt:new Date().toISOString(),from:tel,...extra});
 return {p,request,inbound,state,owner,baseline,pool};
};
for(const service of Object.keys(names)){
 for(const accountFirst of [false,true]){
  const {p,request,inbound,state,owner,baseline}=fixture(service,accountFirst);
  if(!accountFirst){assert.equal((await request()).state,'unavailable');state.owner=owner}
  assert.equal((await request()).state,'unavailable');
  state.active=true;
  assert.equal(await request('begin',{self:false}),403);
  assert.equal(await request('begin',{},'caregiver'),403);
  assert.equal(await request('begin',{},null),403);
  assert.equal((await request('begin',{code:'x'.repeat(24)})).state,'unavailable');
  state.conflict=true;assert.equal((await request()).state,'unavailable');state.conflict=false;
  state.newPending={phase:'pending',expires:deadline};assert.equal((await request()).state,'unavailable');delete state.newPending;
  state.deadline=deadline-1;assert.equal((await request()).state,'unavailable');delete state.deadline;
  assert.equal(state.changes,0);
  const results=await Promise.all([request(),request()]);
  assert.deepEqual(results.map(r=>r.state).sort(),['unavailable','waiting']);
  const {message}=results.find(x=>x.state==='waiting');
  await inbound(message,{from:'+34600000001'});
  await inbound(message,{}, {...line,phoneId:'wrong'});
  await inbound(message,{receivedAt:new Date(0).toISOString()});
  await inbound(message.slice(0,-2)+'!X');
  state.conflict=true;await inbound(message);state.conflict=false;
  state.owner=null;await inbound(message);state.owner=owner;
  assert.equal((await request('status')).state,'unavailable');
  assert.equal(state.changes,1);
  await Promise.all([inbound(message),inbound(message)]);
  assert.deepEqual(await request('status'),{state:'linked',service,deadline});
  assert.equal((await request()).state,'unavailable');
  assert.equal(state.changes,2);
  assert.equal(JSON.stringify(p),baseline);
  assert.equal(await inbound('STOP MED'),false);
  state.owner={...owner,login:'+34600000001'};
  assert.equal((await request('status')).state,'unavailable');state.owner=owner;
  p.guestProof.digest='c'.repeat(64);assert.equal((await request('status')).state,'unavailable');
  state.active=false;assert.equal((await request('status')).state,'unavailable');
 }
 const expired=fixture(service,true);expired.state.active=true;
 expired.p.guestProof.issued-=1800001;assert.equal((await expired.request()).state,'unavailable');
 const stale=fixture(service,true);stale.state.active=true;
 const waiting=await stale.request();[...stale.state.records.values()][0].expires=Date.now()-10;
 await stale.inbound(waiting.message);assert.equal(stale.state.changes,1);
 console.log(service,'demo-first + V2-first OK');
}
// Three consecutive serialization aborts used to return HTTP 503.
for(const code of ['40001','40P01','23505']){
 const f=fixture('checkin',true);
 f.state.active=true;
 const connect=f.pool.connect.bind(f.pool);
 let count=0,rollbacks=0,released=0;
 f.pool.connect=async()=>{
   if(++count>3)return connect();
   return {release(){released++},async query(sql){
     if(sql==='rollback'){rollbacks++;return}
     if(sql.startsWith('begin'))return;
     throw Object.assign(new Error('synthetic'),{code});
   }};
 };
 const result=await f.request();
 if(code==='23505'){
   assert.equal(result,503);assert.equal(count,1);assert.equal(f.state.changes,0);
 }else{
   assert.equal(result.state,'waiting');assert.equal(count,4);assert.equal(f.state.changes,1);
 }
 assert.equal(rollbacks,Math.min(count,3));assert.equal(released,rollbacks);
}
console.log('Bounded retry, rollback and non-retryable errors OK');
const db={query:async()=>({rows:[{phone:tel,subscription_tier:'free'}]})};
assert.equal(await accountBooking(db,actor,actor,'+33600000000'),null);
assert.deepEqual(await accountBooking(db,actor,actor,tel),{});
process.env.VERCEL_ENV='preview';
assert.deepEqual(guestReceipt({get:()=> 'https://start.vyva.life',body:{phone:tel}},{locals:{}},{}),{});
console.log('Phone mismatch and preview gates OK');
