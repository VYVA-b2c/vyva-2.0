import { describe, it, expect } from "vitest";
import type { Pool } from "pg";
import { VoiceSessions, ACTIVE_VOICE_QUESTION_SQL, parseVoiceAnswer, voiceAnswerFeedback, voiceStartInput } from "./voiceSessions";

const id="11111111-1111-4111-8111-111111111111", item="22222222-2222-4222-8222-222222222222";
const otherItem="33333333-3333-4333-8333-333333333333";
const q={id:item,activity_key:"reverse_digits",content_version:"test",level:1,area:"memory",editorial_id:item,prompt:"Synthetic digits",scorer_key:"ordered_tokens",questions:[],max_points:1};
const session={id,mode:"voice",profile_id:"member",device_type:"web",language:"en-GB",client_result_id:"voice-attempt-01",started_at:new Date(),completed_at:null,abandoned:false,metadata:{voice_api:"v1",program_key:"test_voice",voice_content_ids:[item]}};
const step={id:"step",step_index:0,activity_key:"reverse_digits",area:"memory",level:1,content_item_id:item,content_version:"test",completed:false};
function fake(script: Record<string,unknown>[][]) {
  const calls: {sql:string; params?:unknown[]}[]=[];
  const c={async query(sql:string,params?:unknown[]){calls.push({sql,params}); return {rows:["begin","commit","rollback"].includes(sql)?[]:script.shift()??[]};},release(){}};
  return {calls,pool:{connect:async()=>c} as unknown as Pool};
}
describe("voice API",()=>{
  it("reduces server scores to bounded member feedback without exposing points",()=>{
    expect(voiceAnswerFeedback([{detail_key:"response",status:"confirmed",points:1,max_points:1}])).toBe("correct");
    expect(voiceAnswerFeedback([{detail_key:"a",status:"confirmed",points:1,max_points:1},{detail_key:"b",status:"confirmed",points:0,max_points:1}])).toBe("partly_correct");
    expect(voiceAnswerFeedback([{detail_key:"response",status:"confirmed",points:0,max_points:1}])).toBe("incorrect");
    expect(voiceAnswerFeedback([{detail_key:"response",status:"pending_review",points:0,max_points:1}])).toBe("unavailable");
  });
  it("requires a device and URL-safe start key",()=>{
    expect(voiceStartInput({program_key:"test_voice",client_result_id:"voice-attempt-01",device_type:"web"}).deviceType).toBe("web");
    expect(()=>voiceStartInput({program_key:"test_voice",client_result_id:"voice-attempt-01"})).toThrow();
  });
  it("only exposes actively released questions and rejects transcript/points",()=>{
    expect(ACTIVE_VOICE_QUESTION_SQL).toContain("c.is_active = true");
    expect(ACTIVE_VOICE_QUESTION_SQL).toContain("a.is_active = true");
    expect(parseVoiceAnswer({raw_response:{answer:"123"}},q)).toEqual({answer:"123"});
    for(const body of [{raw_response:{answer:"123",points:1}},{raw_response:{answer:"123"},audio:"x"},{raw_response:{transcript:"123"}},{raw_response:{answer:"I think it is 123"}}]) expect(()=>parseVoiceAnswer(body,q)).toThrow();
  });
  it("starts using the active enrollment and device, redacts the question",async()=>{
    const f=fake([[{id:"member",language:"en"}],[],[{id:"enrolled",minutes:5,slots:[{kind:"activity",activityKey:"reverse_digits"}]}],[q],[session],[],[q],[]]);
    const result=await new VoiceSessions(f.pool).start("member",{program_key:"test_voice",client_result_id:"voice-attempt-01",device_type:"web"});
    expect(result.step?.content).toMatchObject({language:"en-GB",payload:{prompt:"Synthetic digits",answer_kind:"digits",questions:[]}});
    expect(result.step?.content.payload.voice_lines).toMatchObject({retry:expect.any(String),closing:expect.any(String)});
    expect(f.calls.find(c=>c.sql.startsWith("insert into public.bc_sessions"))?.params?.slice(2,6)).toEqual(["in_app","en-GB","voice-attempt-01","web"]);
    expect(JSON.parse(String(f.calls.find(c=>c.sql.startsWith("insert into public.bc_sessions"))?.params?.[6]))).toMatchObject({
      target_minutes:5,
      activity_cap:1,
    });
    const releasedQuestionReads=f.calls.filter(c=>c.sql.includes("bc_editorial.voice_practice_items"));
    expect(releasedQuestionReads.every(c=>c.sql.includes("for share of c,a"))).toBe(true);
    expect(releasedQuestionReads.some(c=>c.sql.includes("for share of c,a,i"))).toBe(false);
  });
  it("fails closed when no active question is released",async()=>{
    const f=fake([[{id:"member",language:"en"}],[],[{id:"enrolled",minutes:5,slots:[{kind:"activity",activityKey:"reverse_digits"}]}],[]]);
    await expect(new VoiceSessions(f.pool).start("member",{program_key:"test_voice",client_result_id:"voice-attempt-01",device_type:"web"})).rejects.toThrow("No active released question");
    expect(f.calls.some(c=>c.sql.startsWith("insert into public.bc_sessions"))).toBe(false);
  });
  it("restricts a voice slot to its explicit content pins",async()=>{
    const pins=[item,otherItem];
    const f=fake([[{id:"member",language:"en"}],[],[{id:"enrolled",minutes:5,slots:[
      {kind:"activity",activityKey:"memory_match",deliveryMode:"screen"},
      {kind:"activity",activityKey:"reverse_digits",deliveryMode:"voice",contentItemIds:pins},
    ]}],[q],[session],[],[q],[]]);
    await new VoiceSessions(f.pool).start("member",{program_key:"test_voice",client_result_id:"voice-attempt-01",device_type:"web"});
    const selection=f.calls.find(c=>c.sql.includes("and c.activity_key=$2"));
    expect(selection?.sql).toContain("c.id=any($7::uuid[])");
    expect(selection?.params?.[6]).toEqual(pins);
    expect(selection?.params?.[1]).toBe("reverse_digits");
    expect(f.calls.find(c=>c.sql.includes("join public.bc_programs"))?.sql).not.toContain("p.needs_screen=false");
  });
  it("fails closed when content pins are malformed",async()=>{
    const f=fake([[{id:"member",language:"en"}],[],[{id:"enrolled",minutes:5,slots:[{kind:"activity",activityKey:"reverse_digits",contentItemIds:[item,item]}]}]]);
    await expect(new VoiceSessions(f.pool).start("member",{program_key:"test_voice",client_result_id:"voice-attempt-01",device_type:"web"})).rejects.toThrow("invalid content pins");
    expect(f.calls.some(c=>c.sql.startsWith("insert into public.bc_sessions"))).toBe(false);
  });
  it("stages server-derived results, never persists raw digits",async()=>{
    const f=fake([[session],[step],[q],[{points:1}],[]]);
    await new VoiceSessions(f.pool).record("member",id,0,{raw_response:{answer:"739"}},false);
    expect(f.calls.find(c=>c.sql.includes("voice_rehearsal_score"))?.params).toEqual([item,"739"]);
    const stored=f.calls.find(c=>c.sql.includes("set raw_response"))?.params?.[1] as string;
    expect(stored).not.toContain("739");
    expect(JSON.parse(stored).voice_details[0].points).toBe(1);
  });
  it("requires the step before details; repeats do not score or insert",async()=>{
    const f=fake([[session],[step],[q],[{points:1}]]);
    await expect(new VoiceSessions(f.pool).record("member",id,0,{raw_response:{answer:"739"}},true)).rejects.toThrow("Record the step");
    const duplicate=fake([[{...session,completed_at:new Date()}],[{...step,completed:true}]]);
    const result=await new VoiceSessions(duplicate.pool).record("member",id,0,{raw_response:{answer:"739"}},true);
    expect(result.recorded_step.completed).toBe(true);
    expect(duplicate.calls.some(c=>c.sql.includes("voice_rehearsal_score")||c.sql.startsWith("insert"))).toBe(false);
  });
  it("records details once, with server points and one final refresh",async()=>{
    const detail={detail_key:"response",status:"confirmed",points:1,max_points:1};
    const f=fake([[session],[{...step,raw_response:{voice_details:[detail]}}],[q],[{points:1}],[{id:"d",status:"confirmed"}],[],[],[{...step,completed:true}]]);
    const result=await new VoiceSessions(f.pool).record("member",id,0,{raw_response:{answer:"739"}},true);
    expect(result.next_step).toBeNull();
    expect(result.recorded_step.feedback).toBe("correct");
    expect(f.calls.filter(c=>c.sql.includes("bc_refresh_step_from_details"))).toHaveLength(1);
    expect(f.calls.find(c=>c.sql.startsWith("insert into public.bc_step_details"))?.params?.[2]).toBe(JSON.stringify([detail]));
  });
});
