import {PGlite} from '@electric-sql/pglite'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {medLog} from '../server/routes/medLog.mjs'
const pg=new PGlite()
process.env.ACCOUNT_ACTIVITIES_ENABLED='true'
await pg.exec(`
create table users(id text,active_profile_id text);
create table profiles(id text,disabled_at timestamptz,account_status text);
create table profile_memberships(user_id text,profile_id text,role text,status text);
create table my_medicines(id uuid,user_id text,display_name text,dose_text text,common_name text,schedule_times text[],updated_at timestamptz,created_at timestamptz,inventory_tracking_enabled boolean,inventory_unit text,dose_unit text,status text);
create table medication_inventory_events(id uuid primary key,user_id text,medicine_id uuid,event_type text,quantity numeric,unit text,occurred_on date,source text,actor_user_id text,actor_role text,metadata jsonb);
create table medication_safety_cases(id uuid primary key,user_id text,status text,signal_type text,suspected_medication text,reaction text,reaction_started_at timestamptz,export_ready boolean);
create table medication_adherence(id uuid primary key,user_id text,medication_name text,scheduled_time text,status text,confirmed_by text,confirmed_taken_at timestamptz,created_at timestamptz);
insert into users values('actor','elder');
insert into profiles values('elder',null,'enabled');
insert into profile_memberships values('actor','elder','elder','active');
insert into my_medicines values(gen_random_uuid(),'elder','TEST',null,null,'{09:00,11:00}',now(),now()-interval '2 days',true,'units',null,'active');`)
const pool={connect:async()=>({release(){},async query(sql,v=[]){
 const r=await pg.query(sql,v)
 return {rows:r.rows,rowCount:r.rows.length||r.affectedRows}
}})}
async function call(body,inventory=true){
 const req={method:body?'POST':'GET',body,user:{id:'actor',authProvider:'session'},get:()=> 'elder',entitlement:{profileId:'elder'},is:()=>true}
 const res={set(){},sendStatus:s=>s,status(){return this},json:x=>x}
 return medLog(req,res,pool,async()=>inventory)
}
const [item]=(await call()).items
const event={...item,confirmed:true,requestId:randomUUID(),kind:'taken',slot:'09:00',at:new Date(Date.now()-10000).toISOString()}
assert.equal(await call({...event,confirmed:false}),400)
assert.equal(await call({...event,id:randomUUID()}),409)
assert.equal(await call({...event,slot:'12:00'}),409)
assert.equal((await call(event)).saved,true)
assert.equal(await call({...event,requestId:randomUUID(),kind:'missed'}),409)
assert.equal((await call({...event,requestId:randomUUID(),slot:'11:00',kind:'missed'})).saved,true)
const symptom={...event,kind:'symptom',note:'synthetic'}
assert.equal((await call(symptom)).saved,true)
assert.equal(await call(symptom),409)
const stock={...event,kind:'stock',quantity:0}
assert.equal(await call(stock,false),403)
assert.equal((await call(stock)).saved,true)
assert.equal(await call({...stock,requestId:randomUUID()}),409)
await pg.exec("update users set active_profile_id='other'")
assert.equal(await call(),403)
await pg.exec("update users set active_profile_id='elder';update profile_memberships set status='revoked'")
assert.equal(await call(event),403)
console.log('Account events, profile isolation, stale revisions, replay and permissions passed')
await pg.close()
