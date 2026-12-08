/* eslint-disable @typescript-eslint/no-explicit-any -- test doubles for the voice API client */
import { describe,it,expect,vi } from "vitest";
import { BrainCoachVoiceSession, shapeVoiceAnswer, type BrainCoachVoiceStep } from "./brainCoachVoiceSession";

const step:BrainCoachVoiceStep={step_index:0,content:{language:"en",payload:{prompt:"Synthetic",answer_kind:"digits",questions:[]}}};
const session={id:"test-session"};
describe("Brain Coach voice bridge",()=>{
  it("posts only raw answers, preserves stage IDs and completes after details",async()=>{
    const calls:{path:string;body:any}[]=[];let n=0;let eventFailures=0;
    const bridge=new BrainCoachVoiceSession(async(path,body)=>{
      calls.push({path,body});
      if(path.endsWith("/events")&&eventFailures++===0)throw Error("lost event");
      return {session,step:path===""?step:null,next_step:null};
    },()=>"web",()=>("event-id-"+(++n)));
    await bridge.start("voice-program");
    const submitted=await bridge.submit(0,{answer:"123",transcript:"ignored",points:100,audio:"ignored"});
    expect(submitted.feedback).toBe("unavailable");
    expect(calls[0]?.body).toMatchObject({mode:"voice",device_type:"web",client_result_id:"event-id-1"});
    const events=calls.filter(c=>c.path.endsWith("/events"));
    expect(events[0]?.body).toEqual(events[1]?.body);
    expect(events[2]?.body.type).toBe("answering");
    expect(calls.filter(c=>c.path.includes("/steps/")).map(c=>c.body)).toEqual([{raw_response:{answer:"123"}},{raw_response:{answer:"123"}}]);
    expect(calls[calls.length-1]?.path).toBe("/test-session/complete");
    await bridge.abandon();
  });
  it("reports all explicit stages and abandons on disconnect timeout",async()=>{
    vi.useFakeTimers();
    try{
      const events:string[]=[];let n=0;
      const bridge=new BrainCoachVoiceSession(async(path,body:any)=>{events.push(path.endsWith("/events")?body.type:path);return {session,step};},()=>"web",()=>("event-id-"+(++n)),200_000);
      await bridge.start("voice-program");
      await bridge.stage("transcription_failed");await bridge.stage("disconnected");await bridge.stage("reconnected");await bridge.stage("disconnected");
      await vi.advanceTimersByTimeAsync(60_001);
      expect(events).toEqual(["","listening","transcription_failed","disconnected","reconnected","disconnected","/test-session/abandon"]);
    } finally {vi.useRealTimers();}
  });
  it("does not accept long answers or invalid digit strings",()=>{
    expect(()=>shapeVoiceAnswer(step,{answer:"I think 123"})).toThrow();
    expect(()=>shapeVoiceAnswer(step,{answer:"1".repeat(81)})).toThrow();
  });
  it("normalises clearly structured spoken digits before submission",()=>{
    expect(shapeVoiceAnswer(step,{answer:869})).toEqual({answer:"869"});
    expect(shapeVoiceAnswer(step,{answer:"8 6 9"})).toEqual({answer:"869"});
    expect(shapeVoiceAnswer(step,{answer:"8, 6, 9"})).toEqual({answer:"869"});
  });
  it("maps ordered story answers to the exact returned question ids",()=>{
    const story:BrainCoachVoiceStep={step_index:1,content:{language:"en",payload:{prompt:"Synthetic story",answer_kind:"questions",questions:[{id:"who",question:"Who?"},{id:"where",question:"Where?"}]}}};
    expect(shapeVoiceAnswer(story,{answers:["Liz",null]})).toEqual({answers:{who:"Liz",where:null}});
    expect(shapeVoiceAnswer(story,{answers:'{"who":"Liz","where":null}'})).toEqual({answers:{who:"Liz",where:null}});
  });
});
