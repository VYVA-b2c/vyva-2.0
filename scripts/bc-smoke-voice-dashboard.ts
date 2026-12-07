/* eslint-disable @typescript-eslint/no-explicit-any -- manual script wrapping untyped pg client calls */
// Real route integration test, Development only. All fixture writes are rolled
// back in one outer transaction. No schema changes and no real member data.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Pool } from "pg";

const ref="atrcywgzhbylcwxzgskt";
const connection=process.env.DATABASE_URL;
if (!connection || process.env.NODE_ENV!=="development") throw Error("Development smoke requires NODE_ENV=development and DEV_DATABASE_URL");
const url=new URL(connection);
if (url.hostname!=="db."+ref+".supabase.co" && !(url.hostname.endsWith(".pooler.supabase.com") && decodeURIComponent(url.username).endsWith("."+ref))) {
  throw Error("Refusing to run against any database other than the approved Development project");
}
process.env.JWT_SECRET ??= randomUUID();
const suffix=randomUUID();
const member="dev-synthetic-voice-api-"+suffix;
const caregiver="dev-synthetic-voice-caregiver-"+suffix;
const program="dev_voice_api_"+suffix.replace(/-/g,"_");
process.env.VYVA_BRAIN_COACH_VOICE_PILOT_USER_IDS=member;
process.env.BRAIN_COACH_VOICE_PROGRAM_KEY=program;
process.env.BRAIN_COACH_VOICE_PROVIDER="stub";
const {pool}=await import("../server/db.js");
const {authMiddleware,requireUser}=await import("../server/middleware/auth.js");
const {default:brainCoach}=await import("../server/routes/brainCoach.js");
const {default:caregiverBrainCoach}=await import("../server/routes/caregiverBrainCoach.js");
const sqlClient=await pool.connect();
const originalQuery=pool.query.bind(pool),originalConnect=pool.connect.bind(pool);
let server:ReturnType<express.Express["listen"]>|undefined;
let passed=false;
try {
  await sqlClient.query("begin");
  // Select only source metadata until a test-only release is established.
  const source=(await sqlClient.query("select id,version,engine_level from bc_editorial.voice_practice_items where activity_key='reverse_digits' and locale='en-GB' and delivery_mode='voice' and scorer_key='ordered_tokens' and scorer_version=2 and engine_level is not null order by version desc,id limit 1")).rows[0];
  assert.ok(source,"No editorial reverse-digit fixture");
  await sqlClient.query("insert into public.users(id,password_hash) values($1,'revoked:synthetic'),($2,'revoked:synthetic')",[member,caregiver]);
  await sqlClient.query("insert into public.profiles(id,full_name,language,role) values($1,'Synthetic Member','en','user'),($2,'Synthetic Caregiver','en','user')",[member,caregiver]);
  await sqlClient.query("update public.users set active_profile_id=$2 where id=$1",[caregiver,member]);
  await sqlClient.query("insert into public.profile_memberships(user_id,profile_id,role,status,permissions) values($1,$2,'caregiver','active',$3::jsonb)",[caregiver,member,JSON.stringify({brain_coach:{view_summary:true}})]);
  // Row locks and uncommitted changes keep the synthetic release invisible
  // to other connections. Neither the program nor activity is left active.
  await sqlClient.query("update public.bc_activities set is_active=true where key='reverse_digits' and voice_capable=true");
  const released=(await sqlClient.query("insert into public.bc_content_items(activity_key,level,language,payload,is_active,content_version) values('reverse_digits',$1,'en',jsonb_build_object('editorial_item_id',$2::text),true,$3) returning id",[source.engine_level,source.id,source.version])).rows[0];
  await sqlClient.query("insert into public.bc_programs(key,name,slots,sessions_week,session_target,minutes,needs_screen,is_active) values($1,'Synthetic voice API proof',$2::jsonb,1,1,3,false,true)",[program,JSON.stringify([{kind:"activity",activityKey:"reverse_digits",deliveryMode:"voice",level:source.engine_level,contentItemIds:[released.id]}])]);
  await sqlClient.query("insert into public.bc_member_programs(profile_id,program_key,state) values($1,$2,'active')",[member,program]);

  // Both the actual routers and Drizzle's access checks use the same physical
  // connection. Their ordinary transactions become savepoints inside the fixture.
  const query=(...args: any[]) => (sqlClient.query as any).apply(sqlClient,args);
  const localClient={query:async(...args:any[])=>{
    if(args[0]==="begin")return query("savepoint voice_api_smoke");
    if(args[0]==="commit")return query("release savepoint voice_api_smoke");
    if(args[0]==="rollback"){await query("rollback to savepoint voice_api_smoke");return query("release savepoint voice_api_smoke");}
    return query(...args);
  },release(){}};
  (pool as Pool).query=query as Pool["query"];
  (pool as Pool).connect=(async()=>localClient) as unknown as Pool["connect"];

  const app=express();
  app.use(express.json(),authMiddleware);
  app.use("/api/brain-coach",requireUser,brainCoach);
  app.use("/api/caregiver/brain-coach",caregiverBrainCoach);
  server=app.listen(0,"127.0.0.1");
  await new Promise<void>((resolve,reject)=>{if(server!.listening)resolve();else{server!.once("listening",resolve);server!.once("error",reject);}});
  const base="http://127.0.0.1:"+(server.address() as AddressInfo).port;
  const call=async(path:string,body?:unknown,actor=member,wanted=200)=>{
    const response=await fetch(base+path,{method:body===undefined?"GET":"POST",headers:{"x-user-id":actor,"Content-Type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(15_000)});
    const result=await response.json();
    assert.equal(response.status,wanted,"Unexpected status from "+path+" ("+String(result.error??"")+")");
    return result;
  };
  const caregiverPath="/api/caregiver/brain-coach/"+member+"/voice-practice";
  const before=await call(caregiverPath,undefined,caregiver);
  assert.equal(before.total.voice,0);
  const startBody={mode:"voice",device_type:"web",program_key:program,client_result_id:randomUUID()};
  const start=await call("/api/brain-coach/sessions",startBody);
  assert.equal(start.session.mode,"voice");assert.equal(start.session.device_type,"web");
  const retry=await call("/api/brain-coach/sessions",startBody);
  assert.equal(retry.session.id,start.session.id);
  assert.equal(start.step.step_index,0);
  const id=start.session.id,path="/api/brain-coach/sessions/"+id;
  // Read the expected synthetic answer only from the actual active served row.
  const chosen=(await sqlClient.query("select i.answer_key->'sequence' as digits from public.bc_content_items c join public.bc_activities a on a.key=c.activity_key join bc_editorial.voice_practice_items i on i.id::text=c.payload->>'editorial_item_id' where c.id=$1 and c.is_active=true and a.is_active=true and i.delivery_mode='voice'",[start.step.content.id])).rows[0];
  assert.ok(chosen?.digits);
  const raw={raw_response:{answer:chosen.digits.join("")}};
  const events=["listening","transcription_failed","disconnected","reconnected","answering"].map(type=>({type,step_index:0,client_event_id:randomUUID()}));
  for (const event of events) await call(path+"/events",event,member,202);
  const duplicate=await call(path+"/events",events[0],member,202);
  assert.equal(duplicate.duplicate,true);
  await call(path+"/steps/0",{...raw,points:100},member,400);
  const staged=await call(path+"/steps/0",raw);
  assert.equal(staged.recorded_step.completed,false);
  const details=await call(path+"/steps/0/details",raw);
  assert.equal(details.recorded_step.completed,true);assert.equal(details.next_step,null);
  await call(path+"/steps/0/details",raw);
  const finished=await call(path+"/complete",{});
  assert.ok(finished.session.completed_at);
  await call(path+"/complete",{});
  assert.equal((await call(path+"/events",events[0],member,202)).duplicate,true);
  const dbProof=(await sqlClient.query("select st.score,st.accuracy_pct,st.raw_response,(select count(*)::int from public.bc_step_details d where d.step_id=st.id) as details,(select count(*)::int from public.bc_session_events e where e.session_id=st.session_id and e.event_key like 'client:%') as client_events from public.bc_session_steps st where st.session_id=$1",[id])).rows[0];
  assert.equal(Number(dbProof.score),1);assert.equal(Number(dbProof.accuracy_pct),100);
  assert.equal(dbProof.details,1);assert.equal(dbProof.client_events,5);
  assert.deepEqual(Object.keys(dbProof.raw_response),["voice_details"]);
  const after=await call(caregiverPath,undefined,caregiver);
  assert.equal(after.total.sessions,1);assert.equal(after.total.voice,1);assert.equal(after.total.completed,1);
  // A second synthetic start/abandon verifies terminal behavior without
  // changing the caregiver assertion above.
  const interrupted=await call("/api/brain-coach/sessions",{...startBody,client_result_id:randomUUID()});
  const abandoned=await call("/api/brain-coach/sessions/"+interrupted.session.id+"/abandon",{});
  assert.equal(abandoned.session.abandoned,true);
  passed=true;
  console.log("Development HTTP proof: caregiver voice=1, completed=1; server scoring=1/1; five deduplicated client events; complete/abandon verified.");
} finally {
  if(server) await new Promise<void>(resolve=>{server!.close(()=>resolve());server!.closeAllConnections();});
  pool.query=originalQuery as Pool["query"];pool.connect=originalConnect as Pool["connect"];
  try { await sqlClient.query("rollback"); }
  finally { sqlClient.release(); await pool.end(); }
  if(passed)console.log("Synthetic fixture rolled back; no persistent rows or activation changes.");
}
