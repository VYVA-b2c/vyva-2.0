// @vitest-environment node
import { createHmac } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { sharedCoach } from "./sharedCoach.js";

vi.mock("../db.js",()=>({pool:{
  query:async(_:string,args:string[])=>({rows:[args[1]==="curious_minds"
    ? {id:"c",content_version:"1",activity_key:"curious_minds",level:1,scorer_key:"engagement_only",
      max_points:0,prompt:"What surprised you today?",editorial_id:"reflection",questions:[]}
    : {id:"v",content_version:"1",activity_key:"opposites",level:1,
      scorer_key:"accepted_phrase",prompt:"Opposite of hot?",editorial_id:"sample",questions:[]}]}),
  connect:async()=>({release(){},query:async(_:string,args:string[])=>({rows:[{points:args[1]==="cold"?1:0}]})})
}}));
vi.mock("../lib/brainCoach/index.js",()=>({createBrainCoachEngine:()=>({storage:{
  getActivity:async()=>({isActive:true,supportsScreen:true,area:"memory"}),
  listContentItems:async()=>[{id:"t",language:"en",contentVersion:"1",payload:{words:["ant","boat"]}}],
  getLevelParams:async()=>({})
}})}));
const secret="synthetic-only-secret-for-local-test";
async function request(body:object,valid=true){
  vi.stubEnv("BRAIN_COACH_ENGINE_ENABLED","true");
  vi.stubEnv("BRAIN_COACH_ENGINE_SECRET",secret);
  vi.stubEnv("BRAIN_COACH_ENGINE_ACTIVITIES","word_recall,opposites,curious_minds");
  const stamp=String(Date.now());
  const signature=createHmac("sha256",secret).update("shared-coach/v1\n"+stamp+"\n"+JSON.stringify(body)).digest("hex");
  let status=200;
  const res={set(){},status(n:number){status=n;return this;},sendStatus(n:number){return {status:n};},
    json(value:object){return {status,...value};}};
  return await sharedCoach({body,get:(name:string)=>name==="x-coach-time"?stamp:valid?signature:""} as never,res as never) as unknown as {status:number;slots:unknown[]};
}
afterEach(()=>vi.unstubAllEnvs());
it("rejects unsigned requests and unavailable activities",async()=>{
  const body={action:"prepare",mode:"touch",language:"en",slots:[{activity:"word_recall",level:1}]};
  expect((await request(body,false)).status).toBe(403);
  expect((await request({...body,slots:[{activity:"breath_garden",level:1}]})).status).toBe(422);
});
it("scores against stored words and rejects drift",async()=>{
  const slot={activity:"word_recall",level:1,id:"t",version:"1",raw:{score:100,selected_words:["ant"]}};
  const body={action:"score",mode:"touch",language:"en",slots:[slot]};
  expect((await request(body)).slots[0]).toMatchObject({correct:50,possible:100});
  expect((await request({...body,slots:[{...slot,version:"2"}]})).status).toBe(422);
});
it("uses the voice scorer and omits editorial metadata from steps",async()=>{
  const slot={activity:"opposites",level:1};
  const body={action:"prepare",mode:"voice",language:"en",slots:[slot]};
  const result=await request(body);
  expect(result.slots[0]).toMatchObject({content:{payload:{prompt:"Opposite of hot?"}}});
  expect(JSON.stringify(result)).not.toContain("editorial_id");
  const score=await request({...body,action:"score",slots:[{...slot,id:"v",version:"1",raw:{answer:"cold"}}]});
  expect(score.slots[0]).toMatchObject({correct:1,possible:1});
});
it("prepares Curious Minds for participation but refuses performance scoring",async()=>{
  const slot={activity:"curious_minds",level:1};
  const body={action:"prepare",mode:"voice",language:"en",slots:[slot]};
  expect((await request({...body,action:"check"})).slots).toEqual([slot]);
  const prepared=await request(body);
  expect(prepared.slots[0]).toMatchObject({content:{payload:{
    prompt:"What surprised you today?",answer_kind:"reflection"
  }}});
  expect((await request({...body,action:"score",slots:[{...slot,id:"c",version:"1",raw:{answer:"A bird"}}]})).status).toBe(422);
});
