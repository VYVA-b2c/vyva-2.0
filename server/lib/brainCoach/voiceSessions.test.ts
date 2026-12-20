import { describe, it, expect } from "vitest";
import type { Pool } from "pg";
import { VoiceSessions, ACTIVE_VOICE_QUESTION_SQL, parseVoiceAnswer, voiceStartInput } from "./voiceSessions";

const id="11111111-1111-4111-8111-111111111111", item="22222222-2222-4222-8222-222222222222";
const q={id:item,activity_key:"reverse_digits",content_version:"test",level:1,area:"memory",editorial_id:item,prompt:"Synthetic digits",scorer_key:"ordered_tokens",questions:[],max_points:1};
const session={id,mode:"voice",profile_id:"member",device_type:"web",language:"en-GB",client_result_id:"voice-attempt-01",started_at:new Date(),completed_at:null,abandoned:false,metadata:{voice_api:"v1",program_key:"test_voice",voice_content_ids:[item]}};
const step={id:"step",step_index:0,activity_key:"reverse_digits",area:"memory",level:1,content_item_id:item,content_version:"test",completed:false};
function fake(script: Record<string,unknown>[][]) {
  const calls: {sql:string; params?:unknown[]}[]=[];
  const c={async query(sql:string,params?:unknown[]){calls.push({sql,params}); return {rows:["begin","commit","rollback"].includes(sql)?[]:script.shift()??[]};},release(){}};
  return {calls,pool:{connect:async()=>c} as unknown as Pool};
}
describe("voice API",()=>{
  it("requires a device and URL-safe start key",()=>{
    expect(voiceStartInput({program_key:"test_voice",client_result_id:"voice-attempt-01",device_type:"web"}).deviceType).toBe("web");
    expect(()=>voiceStartInput({program_key:"test_voice",client_result_id:"voice-attempt-01"})).toThrow();
  });
  it("only exposes actively released questions and rejects transcript/points",()=>{
    expect(ACTIVE_VOICE_QUESTION_SQL).toContain("c.is_active = true");
    expect(ACTIVE_VOICE_QUESTION_SQL).toContain("a.is_active = true");
    expect(parseVoiceAnswer({raw_response:{answer:"123"}},q)).toEqual({answer:"123"});
    for(const body of [{raw_response:{answer:"123",points:1}},{raw_response:{answer:"123"},audio:"x"},{raw_response:{transcript:"123"}},{raw_response:{answer:"I think it is 123"}},{raw_response:{answer:null}}]) expect(()=>parseVoiceAnswer(body,q)).toThrow();
  });
  it.each(["ordered_tokens","spoken_count","numeric_match","accepted_phrase"])(
    "rejects a null single answer for %s instead of completing a skipped step",
    scorerKey => {
      expect(() => parseVoiceAnswer({raw_response:{answer:null}}, {...q,scorer_key:scorerKey})).toThrow(
        "A single-answer voice step requires an answer",
      );
    },
  );
  it("accepts only bounded JSON numbers for numeric activities",()=>{
    const numeric={...q,activity_key:"number_sequence",scorer_key:"numeric_match"};
    expect(parseVoiceAnswer({raw_response:{answer:42}},numeric)).toEqual({answer:42});
    for(const answer of ["42",-1,1001,1.5]) expect(()=>parseVoiceAnswer({raw_response:{answer}},numeric)).toThrow();
    expect(ACTIVE_VOICE_QUESTION_SQL).toContain("'numeric_match'");
  });
  it("records Curious Minds as participation without scoring or storing the reflection",async()=>{
    const curious={...q,activity_key:"curious_minds",scorer_key:"engagement_only",max_points:0};
    const curiousStep={...step,activity_key:"curious_minds"};
    const reflection="A cup could hold pencils, buttons, or a tiny plant.";
    expect(parseVoiceAnswer({raw_response:{answer:reflection}},curious)).toEqual({answer:reflection});
    const f=fake([[session],[curiousStep],[curious],[]]);
    await new VoiceSessions(f.pool).record("member",id,0,{raw_response:{answer:reflection}},false);
    expect(f.calls.some(c=>c.sql.includes("voice_rehearsal_score"))).toBe(false);
    const stored=f.calls.find(c=>c.sql.includes("set raw_response"))?.params?.[1] as string;
    expect(stored).not.toContain(reflection);
    expect(JSON.parse(stored).voice_details).toEqual([
      {detail_key:"response",status:"participated",points:0,max_points:0},
    ]);
  });
  it("starts using the active enrollment and device, redacts the question",async()=>{
    const f=fake([[{id:"member",language:"en"}],[],[{id:"enrolled",slots:[{kind:"activity",activityKey:"reverse_digits"}]}],[q],[session],[],[q],[]]);
    const result=await new VoiceSessions(f.pool).start("member",{program_key:"test_voice",client_result_id:"voice-attempt-01",device_type:"web"});
    expect(result.step?.content).toMatchObject({language:"en-GB",payload:{prompt:"Synthetic digits",answer_kind:"digits",questions:[]}});
    expect(result.step?.content.payload.voice_lines).toMatchObject({retry:expect.any(String),closing:expect.any(String)});
    expect(f.calls.find(c=>c.sql.startsWith("insert into public.bc_sessions"))?.params?.slice(2,6)).toEqual(["in_app","en-GB","voice-attempt-01","web"]);
  });
  it("fails closed when no active question is released",async()=>{
    const f=fake([[{id:"member",language:"en"}],[],[{id:"enrolled",slots:[{kind:"activity",activityKey:"reverse_digits"}]}],[]]);
    await expect(new VoiceSessions(f.pool).start("member",{program_key:"test_voice",client_result_id:"voice-attempt-01",device_type:"web"})).rejects.toThrow("No active released question");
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
  it.each(["odd_one_out","opposites","word_order"])("confirms unmatched %s answers as zero",async activityKey=>{
    const phraseQuestion={...q,activity_key:activityKey,scorer_key:"accepted_phrase"};
    const phraseStep={...step,activity_key:activityKey};
    const f=fake([[session],[phraseStep],[phraseQuestion],[{points:null}],[]]);
    await new VoiceSessions(f.pool).record("member",id,0,{raw_response:{answer:"not a listed answer"}},false);
    const stored=f.calls.find(c=>c.sql.includes("set raw_response"))?.params?.[1] as string;
    expect(JSON.parse(stored).voice_details).toEqual([
      {detail_key:"response",status:"confirmed",points:0,max_points:1},
    ]);
  });
  it("keeps an unrecognised spoken choice unscored and keeps clear choices authoritative",async()=>{
    const question={...q,activity_key:"opposites",locale:"en-GB",prompt:"Which word means the opposite of slow? sweet, fast?",scorer_key:"accepted_phrase"};
    for (const [answer,points,status] of [["past",null,"pending_review"],["first",null,"pending_review"],["sweet",0,"confirmed"],["fast",1,"confirmed"]] as const) {
      const f=fake([[{points}]]);
      const result=await new VoiceSessions(f.pool).score(await f.pool.connect(),question,{raw_response:{answer}},{unclearChoices:true});
      expect(result[0]).toMatchObject({status,points:points??0});
    }
  });
  it.each(["quick","faster","the opposite is speedy"])("accepts the natural opposite of slow: %s",async answer=>{
    const question={...q,activity_key:"opposites",locale:"en-GB",prompt:"Which word means the opposite of slow? sweet, fast?",scorer_key:"accepted_phrase"};
    const f=fake([[{points:null}],[{answer:"fast"}],[{points:1}]]);
    const result=await new VoiceSessions(f.pool).score(await f.pool.connect(),question,{raw_response:{answer}},{unclearChoices:true});
    expect(result[0]).toMatchObject({status:"confirmed",points:1});
    expect(f.calls.at(-1)?.params).toEqual([item,"fast"]);
  });
  it.each(["you go", "Hugh go", "Ugo", "I think you go"])("accepts a complete Hugo transcription variant: %s",async answer=>{
    const riddle={...q,activity_key:"spoken_riddles",locale:"en-GB",scorer_key:"accepted_phrase"};
    const f=fake([[{points:0}],[{answer:"Hugo"}],[{points:1}]]);
    const voice=new VoiceSessions(f.pool);
    const result=await voice.score(await f.pool.connect(),riddle,{raw_response:{answer}});
    expect(result[0].points).toBe(1);
    expect(f.calls.at(-1)?.params).toEqual([item,"Hugo"]);
  });
  it("does not credit a competing name or a homophone of the wrong reviewed name",async()=>{
    const riddle={...q,activity_key:"spoken_riddles",locale:"en-GB",scorer_key:"accepted_phrase"};
    for (const [answer,script] of [["you go or Noah",[[{points:0}]]],["you go",[[{points:0}],[{answer:"Noah"}]]]] as const) {
      const f=fake(script.map(rows=>[...rows]));
      const result=await new VoiceSessions(f.pool).score(await f.pool.connect(),riddle,{raw_response:{answer}});
      expect(result[0].points).toBe(0);
      expect(f.calls.filter(call=>call.sql.includes("voice_rehearsal_score"))).toHaveLength(1);
    }
  });
  it("confirms unmatched story details as zero because no reviewable answer is retained",async()=>{
    const storyQuestion={...q,activity_key:"immediate_story_recall",scorer_key:"role_responses",questions:[{id:"who"}]};
    expect(parseVoiceAnswer({raw_response:{answers:{who:null}}},storyQuestion)).toEqual({answers:{who:null}});
    const storyStep={...step,activity_key:"immediate_story_recall"};
    const f=fake([[session],[storyStep],[storyQuestion],[{points:null}],[]]);
    await new VoiceSessions(f.pool).record("member",id,0,{raw_response:{answers:{who:"not remembered"}}},false);
    const stored=f.calls.find(c=>c.sql.includes("set raw_response"))?.params?.[1] as string;
    expect(JSON.parse(stored).voice_details).toEqual([
      {detail_key:"who",status:"confirmed",points:0,max_points:1},
    ]);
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
    expect(f.calls.filter(c=>c.sql.includes("bc_refresh_step_from_details"))).toHaveLength(1);
    expect(f.calls.find(c=>c.sql.startsWith("insert into public.bc_step_details"))?.params?.[2]).toBe(JSON.stringify([detail]));
  });
});

it("accepts English story lead-ins only when the complete answer still matches the reviewed variant",async()=>{
  const question={...q,activity_key:"immediate_story_recall",locale:"en-GB",scorer_key:"role_responses",questions:[{id:"what"},{id:"where"}]};
  const f=fake([]),voice=new VoiceSessions(f.pool);
  const c=await f.pool.connect();
  const inputs:string[]=[];
  const client={query:async (_sql:string,args:string[])=>{
    const v=JSON.parse(args[1]!);
    expect(v.where).toBeNull();
    inputs.push(v.what);
    return {rows:[{points:v.what==="violin"?1:null}]};
  }} as unknown as typeof c;
  const check=async (what:string,locale="en-GB")=>(await voice.score(client,{...question,locale},
    {raw_response:{answers:{what,where:null}}}))[0]?.points;
  expect(await check("violin")).toBe(1);
  expect(inputs).toEqual(["violin"]);
  for(const answer of ["It was violin","It was a violin","The answer is the violin","It’s violin"])
    expect(await check(answer)).toBe(1);
  for(const answer of ["It was not a violin","violin or flute","It was a violin or flute","It was a flute","I forgot"])
    expect(await check(answer)).toBe(0);
  expect(await check("It was violin","fr-FR")).toBe(0);
});

it.each([
  ["en-GB", "Sara sees a poster showing birds in the park.", "birds", "birds in the park", "It was birds in the park", "birds or dogs", "not birds", "birds at the zoo"],
  ["de-DE", "Sara sieht Vögel im Park.", "Vögel", "Vögel im Park", "Es waren Vögel im Park", "Vögel oder Hunde", "nicht Vögel", "Vögel im Zoo"],
  ["es-ES", "Sara ve pájaros en el parque.", "pájaros", "pájaros en el parque", "Creo que eran pájaros en el parque", "pájaros o perros", "no pájaros", "pájaros en el zoo"],
  ["fr-FR", "Sara voit des oiseaux dans le parc.", "oiseaux", "oiseaux dans le parc", "Je pense que ce sont des oiseaux dans le parc", "oiseaux ou chiens", "pas oiseaux", "oiseaux au zoo"],
  ["pt-PT", "Sara vê pássaros no parque.", "pássaros", "pássaros no parque", "Acho que eram pássaros no parque", "pássaros ou cães", "não pássaros", "pássaros no zoo"],
])("accepts a reviewed %s detail with accurate surrounding story context",async(locale,prompt,variant,contextual,leadIn,alternative,negative,wrongLocation)=>{
  const question={...q,activity_key:"immediate_story_recall",locale,prompt,scorer_key:"role_responses",questions:[{id:"what"}]};
  const f=fake([]),voice=new VoiceSessions(f.pool);
  const c=await f.pool.connect();
  const client={query:async (sql:string,args:string[])=>{
    if(sql.startsWith("select answer_key"))return {rows:[{answer_key:{details:[{id:"what",variants:[variant]}]}}]};
    const value=JSON.parse(args[1]!).what;
    return {rows:[{points:value===variant?1:null}]};
  }} as unknown as typeof c;
  const check=async (what:string)=>(await voice.score(client,question,{raw_response:{answers:{what}}}))[0]?.points;
  expect(await check(variant)).toBe(1);
  expect(await check(contextual)).toBe(1);
  expect(await check(leadIn)).toBe(1);
  for(const answer of [alternative,negative,wrongLocation,`${variant}house`])expect(await check(answer)).toBe(0);
});
it.each([
  ["en-GB", "Hugo sees a poster showing dogs in the garden.", "dogs", "dogs in garden", "I think the dogs in garden", "dogs in school", "dogs or cats"],
  ["de-DE", "Sara sieht Vögel im Park.", "Vögel", "Vögel in dem Park", "Es waren Vögel in Park", "Vögel in Zoo", "Vögel oder Hunde"],
  ["es-ES", "Sara ve pájaros en el parque.", "pájaros", "pájaros en parque", "Creo que eran pájaros en parque", "pájaros en zoo", "pájaros o perros"],
  ["fr-FR", "Sara voit des oiseaux dans le parc.", "oiseaux", "oiseaux dans parc", "Ce sont des oiseaux dans parc", "oiseaux dans zoo", "oiseaux ou chiens"],
  ["pt-PT", "Sara vê pássaros no parque.", "pássaros", "pássaros em parque", "Acho que eram pássaros no parque", "pássaros no zoo", "pássaros ou cães"],
])("accepts contextual answers with missing articles in %s",async(locale,prompt,variant,contextual,leadIn,wrongLocation,alternative)=>{
  const question={...q,activity_key:"immediate_story_recall",locale,prompt,scorer_key:"role_responses",questions:[{id:"what"}]};
  const f=fake([]),voice=new VoiceSessions(f.pool);
  const c=await f.pool.connect();
  const client={query:async (sql:string,args:string[])=>{
    if(sql.startsWith("select answer_key"))return {rows:[{answer_key:{details:[{id:"what",variants:[variant]}]}}]};
    const value=JSON.parse(args[1]!).what;
    return {rows:[{points:value===variant?1:null}]};
  }} as unknown as typeof c;
  const check=async (what:string)=>(await voice.score(client,question,{raw_response:{answers:{what}}}))[0]?.points;
  expect(await check(contextual)).toBe(1);
  expect(await check(leadIn)).toBe(1);
  expect(await check(wrongLocation)).toBe(0);
  expect(await check(alternative)).toBe(0);
  if(locale==="en-GB"){
    for(const answer of ["dogs that were in the garden","there were dogs in the garden","poster showing dogs","dogs garden"])expect(await check(answer)).toBe(1);
    for(const answer of ["dogs in the zoo","there were not dogs in the garden","dogs or cats in garden","dogs with a car"])expect(await check(answer)).toBe(0);
  }
});
it("does not borrow a contextual detail from another event in the same or following sentence",async()=>{
  const question={...q,activity_key:"immediate_story_recall",locale:"en-GB",prompt:"Nina sketches dogs at the museum on Thursday. Rosa chooses a picture of apples for a postcard.",scorer_key:"role_responses",questions:[{id:"what"}]};
  const f=fake([]),voice=new VoiceSessions(f.pool);
  const c=await f.pool.connect();
  const client={query:async (sql:string,args:string[])=>{
    if(sql.startsWith("select answer_key"))return {rows:[{answer_key:{details:[{id:"what",variants:["dogs"]}]}}]};
    return {rows:[{points:JSON.parse(args[1]!).what==="dogs"?1:null}]};
  }} as unknown as typeof c;
  const check=async (answer:string,prompt=question.prompt)=>(await voice.score(client,{...question,prompt},{raw_response:{answers:{what:answer}}}))[0]?.points;
  expect(await check("dogs at museum")).toBe(1);
  expect(await check("dogs museum")).toBe(1);
  expect(await check("dogs for a postcard")).toBe(0);
  expect(await check("dogs for postcard", "Nina sketches dogs at the museum and Rosa chooses apples for a postcard.")).toBe(0);
  expect(await check("dogs under museum")).toBe(0);
});