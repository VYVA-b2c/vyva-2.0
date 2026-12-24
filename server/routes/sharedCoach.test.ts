// @vitest-environment node
import { createHmac } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { publicStep } from "../lib/brainCoach/voiceSessions.js";
import { exposurePayload, reviewedAnswer, sharedCoach } from "./sharedCoach.js";

const story = vi.hoisted(() => ({
  id: "story", content_version: "1", activity_key: "immediate_story_recall", level: 1,
  scorer_key: "role_responses", locale: "fr-FR", max_points: 1,
  prompt: "Leo croque des livres.", editorial_id: "story-editorial",
  questions: [{ id: "detail_1", question: "Que croque Leo?" }],
}));

vi.mock("../db.js",()=>({pool:{
  query:async(_:string,args:string[])=>({rows:[args[1]==="immediate_story_recall" ? story : args[1]==="word_order"
    ? {id:"word",content_version:"1",activity_key:"word_order",level:1,scorer_key:"accepted_phrase",
      max_points:1,prompt:"cat, boat, jacket. Which word is in position 2?",editorial_id:"word-order",questions:[]}
    : args[1]==="curious_minds"
    ? {id:"c",content_version:"1",activity_key:"curious_minds",level:1,scorer_key:"engagement_only",
      max_points:0,prompt:"What surprised you today?",editorial_id:"reflection",questions:[]}
    : args[1]==="spoken_riddles" ? {id:"r",content_version:"1",activity_key:"spoken_riddles",level:1,
      scorer_key:"accepted_phrase",prompt:"What keeps you dry in the rain?",editorial_id:"riddle",questions:[]}
    : {id:"v",content_version:"1",activity_key:"opposites",level:1,
      scorer_key:"accepted_phrase",prompt:"Opposite of hot?",editorial_id:"sample",questions:[]}]}),
  connect:async()=>({release(){},query:async(sql:string,args:string[])=>({rows:[sql.startsWith("select answer_key from")
    ? {answer_key:{primary:args[0]==="riddle"?"raincoat":"cold"}} : args[0] === story.editorial_id
      ? { points: JSON.parse(args[1]).detail_1 === "livres" ? 1 : 0 }
      : {points:["cold","boat"].includes(args[1])?1:args[1]==="past"?null:0}]})})
}}));
vi.mock("../lib/brainCoach/index.js",()=>({createBrainCoachEngine:()=>({storage:{
  getActivity:async()=>({isActive:true,supportsScreen:true,area:"memory"}),
  listContentItems:async(activity:string)=>activity==="memory_match"?[{id:"mm",language:"en",contentVersion:"1",payload:{pair_items:[{id:"a"},{id:"b"},{id:"c"}]}}]:activity==="listen_closely"?[{id:"lc",language:"en",contentVersion:"1",payload:{mode:"single",target_event_times:[2000,5000],target_sound_character:"bell"}}]:activity==="remember_later" ? [{id:"rl",language:"en",contentVersion:"1",payload:{
    filler_stream:[{matches_rule:true},{matches_rule:true},{matches_rule:false}],
    intentions:[{type:"event",cue_position_index:1,response_window_items:1}]
  }}] : [{id:"t",language:"en",contentVersion:"1",payload:{words:["ant","boat"]}}],
  getLevelParams:async()=>({response_window_ms:500})
}})}));
const secret="synthetic-only-secret-for-local-test";
async function request(body:object,valid=true){
  vi.stubEnv("BRAIN_COACH_ENGINE_ENABLED","true");
  vi.stubEnv("BRAIN_COACH_ENGINE_SECRET",secret);
  vi.stubEnv("BRAIN_COACH_ENGINE_ACTIVITIES","word_recall,opposites,curious_minds,remember_later,listen_closely,spoken_riddles,memory_match,word_order,immediate_story_recall");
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
it("reveals the reviewed riddle answer only for an explicitly requested signed score",async()=>{
  const slot={activity:"spoken_riddles",level:1,id:"r",version:"1",raw:{answer:"umbrella"}};
  const body={mode:"voice",language:"en",slots:[slot]};
  expect(JSON.stringify(await request({...body,action:"prepare",reviewAnswer:true}))).not.toContain("raincoat");
  expect(JSON.stringify(await request({...body,action:"score"}))).not.toContain("raincoat");
  expect((await request({...body,action:"score",reviewAnswer:true},false)).status).toBe(403);
  expect((await request({...body,action:"score",reviewAnswer:true})).slots[0]).toMatchObject({correct:0,possible:1,reviewAnswer:"raincoat"});
});
it("returns the correction for another confirmed incorrect voice answer",async()=>{
  const body={action:"score",mode:"voice",language:"en",reviewAnswer:true,slots:[{activity:"opposites",level:1,id:"v",version:"1",raw:{answer:"warm"}}]};
  expect((await request(body)).slots[0]).toMatchObject({correct:0,possible:1,reviewAnswer:"cold"});
  const correct=await request({...body,slots:[{...body.slots[0],raw:{answer:"cold"}}]});
  expect(correct.slots[0]).not.toHaveProperty("reviewAnswer");
  const unclear=await request({...body,slots:[{...body.slots[0],raw:{answer:"past"}}]});
  expect(unclear.slots[0]).toMatchObject({correct:0,possible:0});
  expect(unclear.slots[0]).not.toHaveProperty("reviewAnswer");
});
it("speaks only the verified answer for the scored voice question",()=>{
  expect(reviewedAnswer({count:3},"spoken_count","response")).toBe("3");
  expect(reviewedAnswer({number:12},"numeric_match","response")).toBe("12");
  expect(reviewedAnswer({sequence:["1","0","2"]},"ordered_tokens","response")).toBe("1, 0, 2");
  const story={details:[{id:"first",variants:["garden"]},{id:"second",variants:["a pot","pot"]}]};
  expect(reviewedAnswer(story,"role_responses","second")).toBe("a pot");
  expect(reviewedAnswer(story,"role_responses","unknown")).toBeUndefined();
  expect(reviewedAnswer({primary:"line\nbreak"},"accepted_phrase","response")).toBeUndefined();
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

it("reports both parts of Level 2 Remember Later without trusting client scores",async()=>{
  const slot={activity:"remember_later",level:2,id:"rl",version:"1"};
  const hit=[{intention_index:0,at_filler_index:1}];
  for(const [ongoing_taps,intention_fires,correct] of [
    [[],[],0], [[0],[],15], [[0,0],[],15], [[0,2],[],0],
    [[0,1],[],30], [[],hit,70], [[0,1],hit,100]
  ] as const){
    const raw={ongoing_taps,intention_fires,score:100};
    const body={action:"score",mode:"touch",language:"en",slots:[{...slot,raw}]};
    expect((await request(body)).slots[0]).toMatchObject({correct,possible:100});
  }
});

it("lists only public content and pins exact versions in both modes",async()=>{
  for (const [mode,activity,id] of [["voice","opposites","v"],["touch","remember_later","rl"]] as const){
    const slot={activity,level:1};
    const body={mode,language:"en",slots:[slot],action:"catalog"};
    const result=await request(body);
    expect(result.slots[0]).toMatchObject({candidates:[{id,version:"1"}]});
    expect(JSON.stringify(result)).not.toMatch(/matches_rule|scorer_key|answer_key/);
    const pin={...body,action:"pin",slots:[{...slot,id,version:"1"}]};
    expect((await request(pin)).slots[0]).toMatchObject({content:{id,content_version:"1"}});
    expect((await request({...pin,slots:[{...slot,id,version:"obsolete"}]})).status).toBe(422);
    expect((await request(body,false)).status).toBe(403);
  }
});

it("identifies replayed memory exercises independently of metadata and tempo", () => {
  const tiles = { sequence: ["cup","spoon"], tempo_ms: 860 };
  const cards = [{ emoji: "🍎", label: "apple" }, { emoji: "🍐", label: "pear" }];
  expect(exposurePayload("memory_match", { pair_items: cards })).toEqual(
    exposurePayload("memory_match", { pair_items: [...cards].reverse(), source_variant_id: "new" }));
  expect(exposurePayload("sequence_memory", tiles)).toEqual(
    exposurePayload("sequence_memory", { ...tiles, tempo_ms: 780 }));
  expect(exposurePayload("sequence_memory", tiles)).not.toEqual(
    exposurePayload("sequence_memory", { ...tiles, reverse: true }));
  expect(exposurePayload("word_recall", { words: ["a","b"] })).toEqual(
    exposurePayload("word_recall", { words: ["b","a"], source_legacy_level: 5 }));
  expect(exposurePayload("word_recall", { words: ["a","b"], challenge_kind: "order" })).not.toEqual(
    exposurePayload("word_recall", { words: ["b","a"], challenge_kind: "order" }));
});

it("credits hits and deducts false alarms for listening tasks",async()=>{
 const slot={activity:"listen_closely",level:1,id:"lc",version:"1"};
 for(const [taps_ms,correct] of [[[2000,5000],100],[[2000,5000,7000],50],[[2000,5000,7000,8000],0]] as const){
  const response=await request({action:"score",mode:"touch",language:"en",slots:[{...slot,raw:{taps_ms}}]});
  expect(response.slots[0]).toMatchObject({correct,possible:100});
 }
});

it("returns Memory Match composite separately from legacy efficiency points",async()=>{
  const body={action:"score",mode:"touch",language:"en",slots:[{activity:"memory_match",level:1,id:"mm",version:"1",raw:{reveals:["a","b","a","a","b","b","c","c"]}}]};
  expect((await request(body)).slots[0]).toMatchObject({correct:75,possible:100,compositeScore:90});
});

it("rephrases console prepare and pin while preserving catalogue prompts, app prompts and scoring", async () => {
  const prompt = "cat, boat, jacket. Which word is in position 2?";
  const wording = "Here are the words. cat, boat, jacket. What was the second word?";
  const slot = { activity: "word_order", level: 1 };
  const body = { mode: "voice", language: "en", slots: [slot] };
  const pinned = { ...slot, id: "word", version: "1" };
  expect((await request({ ...body, action: "prepare" })).slots[0])
    .toMatchObject({ content: { payload: { prompt: wording } } });
  expect((await request({ ...body, action: "pin", slots: [pinned] })).slots[0])
    .toMatchObject({ content: { payload: { prompt: wording } } });
  expect((await request({ ...body, action: "catalog" })).slots[0])
    .toMatchObject({ candidates: [{ payload: { prompt } }] });
  expect((await request({ ...body, action: "score", slots: [{ ...pinned, raw: { answer: "boat" } }] })).slots[0])
    .toMatchObject({ correct: 1, possible: 1 });
  expect(publicStep({ ...pinned, activity_key: "word_order", content_version: "1",
    scorer_key: "accepted_phrase", prompt }, 0, "en-GB").content.payload.prompt).toBe(prompt);
});

it("rephrases console story questions while preserving stored questions, role IDs and scores", async () => {
  const slot = { activity: story.activity_key, level: story.level };
  const pinned = { ...slot, id: story.id, version: story.content_version };
  const body = { mode: "voice", language: "fr", slots: [slot] };
  const expected = { prompt: "Leo dessine des livres.", questions: [{ id: "detail_1", question: "Que dessine Leo ?" }] };
  expect((await request({ ...body, action: "prepare" })).slots[0])
    .toMatchObject({ content: { payload: expected } });
  expect((await request({ ...body, action: "pin", slots: [pinned] })).slots[0])
    .toMatchObject({ content: { payload: expected } });
  expect(publicStep(story, 0, "fr-FR").content.payload.questions)
    .toEqual([{ id: "detail_1", question: "Que croque Leo?" }]);

  for (const [answer, correct] of [["livres", 1], ["fleurs", 0]] as const) {
    const raw = { answers: { detail_1: answer } };
    expect((await request({ ...body, action: "score", slots: [{ ...pinned, raw }] })).slots[0])
      .toMatchObject({ correct, possible: 1 });
  }
});
