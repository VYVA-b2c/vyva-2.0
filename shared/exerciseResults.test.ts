import { describe, expect, it, vi } from "vitest";
import { personalExercises, projectExercises } from "../server/lib/brainCoach/exerciseResults.js";

type Step = Parameters<typeof projectExercises>[0][number];
type Session = Parameters<typeof projectExercises>[1][number];
const now = new Date("2026-03-02T10:00:00Z");
const before = new Date("2026-03-01T10:00:00Z");
const voice: Step = {
  id:"private", step_id:"s1", client_result_id:"client", mode:"voice", activity_key:"number_memory",
  level:2, created_at:now, content_version:"v1", content_item_id:"item", language:"en", channel:"in_app",
  accuracy:100, scorer_key:"ordered_tokens", scorer_version:1, items:1, pending:false, valid:true,
  points:0, possible:1, expected:1,
};
const game: Session = {
  id:"memory", userId:"self", source:"memory_game", activityType:"number_memory", domain:"memory",
  secondaryDomain:null, difficulty:2, difficultyScale:"level", completed:true, abandoned:false, score:1,
  accuracyPct:"72.50", speedPct:null, durationSeconds:20, playedAt:now, language:"en", sourceTable:null,
  sourceSessionId:null, clientResultId:null, metadata:{responseMode:"keypad",answer:"secret"}, createdAt:now,
};
const touch = {...game, source:"think_touch", activityType:"odd_one_out_touch", score:3, accuracyPct:"60",
  metadata:{mode:"touch",contentId:"fixture",contentVersion:"1",total:5,correct:3},clientResultId:"think-touch:a"};
const rows = (steps:Step[], sessions:Session[]=[]) => projectExercises(steps,sessions,"self",500).rows;

describe("personal exercise history",()=>{
  it("keeps a confirmed zero separate from touch percentages and mixed input",()=>{
    const result = rows([voice],[game,{...game,id:"other",metadata:{responseMode:"mixed"}}]);
    expect(result).toHaveLength(3);
    expect(result).toEqual(expect.arrayContaining([
      expect.objectContaining({mode:"voice",metric:"points",value:0,possible:1}),
      expect.objectContaining({mode:"touch",metric:"percent",value:72.5}),
      expect.objectContaining({mode:"mixed",value:72.5}),
    ]));
    expect(JSON.stringify(result)).not.toMatch(/secret|private|client|item|self|previous/);
  });
  it("never substitutes a score for incomplete or assisted evidence",()=>{
    for (const patch of [{valid:false},{items:0},{expected:2},{scorer_key:null},{points:2},{possible:0}]) {
      expect(rows([{...voice,...patch}])[0]).toMatchObject({metric:"unscored",value:null});
    }
    expect(rows([{...voice,pending:true}])[0]).toMatchObject({metric:"pending",value:null});
    expect(rows([{...voice,activity_key:"curious_minds"}])[0]).toMatchObject({metric:"participation",value:null,level:null});
    expect(rows([{...voice,mode:"screen",items:0}])[0]).toMatchObject({mode:"touch",value:100});
  });
  it("matches equivalent independent sessions only",()=>{
    const earlier = {...voice,id:"before",step_id:"old",created_at:before,points:1};
    expect(rows([voice,earlier])[0].previous).toEqual({at:before.toISOString(),value:1});
    for (const change of [{level:1},{id:voice.id},{language:"es"},{channel:"phone"},{content_version:"2"},
      {content_item_id:"other"},{scorer_version:2},{activity_key:"other"},{valid:false},{created_at:now}]) {
      expect(rows([voice,{...earlier,...change}])[0].previous).toBeUndefined();
    }
  });
  it("keeps verified Think & Plan rounds comparable only within the same content",()=>{
    const old = {...touch,id:"earlier",playedAt:before,clientResultId:"think-touch:b"};
    expect(rows([], [touch,old])[0]).toMatchObject({value:3,possible:5,previous:{value:3}});
    expect(rows([], [touch,{...old,metadata:{...old.metadata,contentId:"new"}}])[0].previous).toBeUndefined();
    expect(rows([], [{...touch,score:4}])[0].value).toBeNull();
  });
  it("compares matching versioned keypad and sequence rounds without crossing direction or level",()=>{
    for (const sample of [
      {...game,metadata:{roundVersion:"number_memory_forward_v1",roundCount:1,totalDigitCount:4,
        correctDigitCount:3,responseMode:"keypad",presentationMode:"visual"}},
      {...game,activityType:"sequence_memory",metadata:{sequenceVersion:1,reverse:true,correctCount:3,steps:4}},
    ]) {
      const current = {...sample,score:75,accuracyPct:"75",clientResultId:"a"};
      const old = {...current,id:"older",playedAt:before,clientResultId:"b"};
      expect(rows([], [current,old])[0].previous?.value).toBe(75);
      expect(rows([], [current,{...old,difficulty:3}])[0].previous).toBeUndefined();
      expect(rows([], [current,{...old,metadata:{...old.metadata,reverse:false,responseMode:"voice"}}])[0].previous).toBeUndefined();
    }
  });
  it("excludes duplicate receipts, unrelated accounts, synthetic data and unfinished results",()=>{
    const duplicates = [{clientResultId:"client"},{sourceSessionId:voice.id},{userId:"other"},
      {completed:false},{abandoned:true},{metadata:{synthetic:true}},{metadata:{responseMode:"unknown"}}];
    expect(rows([voice,voice],duplicates.map((patch,i)=>({...game,id:String(i),...patch})))).toHaveLength(1);
    expect(rows([], [game,game])).toHaveLength(1);
    expect(projectExercises([], [game],"self",1).truncated).toBe(true);
  });
  it("stops before reading exercises if the selected profile fails the ownership check",async()=>{
    const query = vi.fn().mockResolvedValue({rows:[]});
    expect(await personalExercises({query} as unknown as Parameters<typeof personalExercises>[0],"self",[game],10)).toBeNull();
    expect(query).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("active_profile_id"),["self"]);
  });
});

describe("personal practice baseline v1", () => {
  const day = 86400000;
  const clock = now.getTime();
  function series(scores: number[], ages = scores.map((_,i) => scores.length-i)): Session[] {
    return scores.map((score,i) => ({...touch,id:"round"+i,clientResultId:"think-touch:"+i,
      playedAt:new Date(clock - ages[i]*day),score,accuracyPct:String(score*20),
      metadata:{...touch.metadata,contentId:"rotated"+i,correct:score}}));
  }
  const trend = (sessions: Session[]) => projectExercises([],sessions,"self",500,clock).rows.find(r=>r.trend)?.trend;
  const base = [2,2,2,2,2];
  it("uses at most two sessions per UTC date, and a separate recent window",()=>{
    expect(trend(series(base,[5,5,5,4,3]))?.status).toBe("building");
    expect(trend(series(base))?.status).toBe("awaiting");
    expect(trend(series([...base,3,3,3],[7,6,5,4,3,1,1,1]))?.status).toBe("watch");
    expect(trend(series([...base,3,3,3],[50,49,48,47,46,3,2,1]))?.status).toBe("stale");
    expect(trend(series(base,[91,5,4,3,-1]))?.sessions).toBe(3);
  });
  it("uses sample variation, the minimum change and three consistent recent observations",()=>{
    expect(trend(series([...base,3,3,3]))).toMatchObject({status:"higher",sessions:8,reference:0.4,recentCount:3});
    expect(trend(series([...base,1,1,1]))?.status).toBe("lower");
    expect(trend(series([...base,3]))?.status).toBe("isolated");
    expect(trend(series([...base,2]))?.status).toBe("collecting");
    expect(trend(series([...base,3,1,3]))?.status).toBe("watch");
    expect(trend(series([0,5,0,5,0,3,3,3]))?.status).toBe("variable");
    expect(trend(series([1,2,3,2,2,3,3,3]))?.status).toBe("within");
  });
  it("gives no trend from incomplete history, retries or incompatible rounds",()=>{
    const s = series([...base,3,3,3]);
    expect(projectExercises([],s,"self",8,clock).rows.some(x=>x.trend)).toBe(false);
    expect(projectExercises([],s,"self",500,clock,true).rows.some(x=>x.trend)).toBe(false);
    expect(trend([...s,...s])?.sessions).toBe(8);
    expect(trend([{...s[0],language:"fr"},{...s[1],difficulty:3},...s.slice(2)])?.sessions).toBe(6);
    for(const flags of [{fatigue:true},{technicalStop:true},{hintsUsed:1},{assisted:true},{baselineEligible:false}]){
      expect(trend(s.map(r=>({...r,metadata:{...(r.metadata as object),...flags}})))).toBeUndefined();
    }
    expect(trend([game,{...game,activityType:"memory_match"}])).toBeUndefined();
  });
  it("counts independent confirmed Voice once per session and separates versions, level and channel",()=>{
    const steps = series([...base,3,3,3]).map((s,i)=>({...voice,id:s.id,step_id:"st"+i,eligible:true,
      completed_at:s.playedAt,created_at:s.playedAt,unit_items:true,content_item_id:"rotated"+i,
      points:i<5?1:0,client_result_id:null}));
    const read = (items: Step[]) => projectExercises(items,[],"self",500,clock).rows.find(x=>x.trend)?.trend;
    expect(read(steps)).toMatchObject({status:"lower",reference:1,recent:0,sessions:8});
    expect(read(steps.flatMap(x=>[x,{...x,step_id:x.step_id+"b"}]))?.sessions).toBe(8);
    for (const change of [{level:3},{language:"de"},{scorer_version:2},{channel:"phone"},{content_version:"v2"},
      {eligible:false},{unit_items:false},{valid:false},{pending:true},{activity_key:"curious_minds"}]){
      expect(read([{...steps[0],...change},...steps.slice(1)])?.sessions).toBe(7);
    }
    const result = projectExercises(steps,series(base),"self",500,clock);
    expect(result.rows.filter(x=>x.trend)).toHaveLength(2);
    expect(JSON.stringify(result)).not.toMatch(/rotated|private|scorer|ordered_tokens/);
  });
});

describe("Attention results from standalone games", () => {
  const listen = {...game, activityType:"listen_closely", source:"listen_closely", score:300, accuracyPct:"0"};
  it.each(["find_it", "oddball", "count_compare"])("keeps historical %s and newer Touch results", mode => {
    for (const metadata of [{mode}, {mode:"touch", listenMode:mode}]) {
      const row = rows([], [{...listen, metadata}])[0];
      expect(row).toMatchObject({mode:"touch", metric:"points", value:300, possible:1000, accuracyPct:0});
      expect(row.previous).toBeUndefined();
    }
  });
  it.each(["dual_task_walk", "number_trails", "listen_closely"])("preserves native points for %s", activityType => {
    const sample = {...game, activityType, source:activityType, metadata:{mode:"touch"}};
    for (const score of [0,820,1000]) {
      expect(rows([], [{...sample, score}])[0]).toMatchObject({value:score, possible:1000, accuracyPct:72.5});
    }
    for (const score of [null, -1, 1001, 1.5]) {
      expect(rows([], [{...sample,score}])[0]).toMatchObject({metric:"percent", value:72.5});
    }
    expect(rows([], [{...sample,score:0,accuracyPct:null}])[0].accuracyPct).toBeUndefined();
    expect(rows([], [{...sample, abandoned:true}])).toEqual([]);
    expect(rows([], [{...sample, userId:"another"}])).toEqual([]);
  });
  it("keeps the input channel authoritative and rejects unknown modes", () => {
    expect(rows([], [{...listen,metadata:{mode:"find_it",responseMode:"voice"}}])[0])
      .toMatchObject({mode:"voice",metric:"percent",value:0});
    expect(rows([], [{...listen,metadata:{mode:"unknown"}}])).toEqual([]);
    expect(rows([], [{...game,metadata:{mode:"oddball"}}])).toEqual([]);
    expect(rows([], [{...game,activityType:"sequence_memory",score:75,accuracyPct:"75",metadata:{}}])[0])
      .toMatchObject({metric:"percent",value:75,possible:null});
  });
});

describe("Sequence trend eligibility", () => {
  it.each([3,4,5,6,7,8])("matches the recorded level for %i steps", steps => {
    const samples = Array.from({length:8}, (_,i) => ({
      ...game, id:"sequence-"+i, clientResultId:"round-"+i,
      activityType:"sequence_memory", difficulty:1 + 3*(steps-3),
      playedAt:new Date(now.getTime() - (8-i)*86400000),
      score:100, accuracyPct:"100",
      metadata:{sequenceVersion:1,reverse:false,steps,correctCount:steps},
    }));
    const read = (input:Session[]) => projectExercises([],input,"self",500,now.getTime()).rows;
    expect(read(samples)[0].level).toBe(steps - 2);
    expect(read(samples)[0].trend).toMatchObject({sessions:8,status:"within"});
    expect(read(samples.map(s=>({...s,difficulty:s.difficulty+1}))).some(r=>r.trend)).toBe(false);
    expect(read(samples.map(s=>({...s,activityType:"number_memory"}))).some(r=>r.trend)).toBe(false);
  });
});

describe("Sequences report boundaries", () => {
  const seq = {...game,activityType:"sequence_memory",difficulty:16,score:88,accuracyPct:"88"};
  const view = (metadata: Record<string, unknown>, difficulty = 16, difficultyScale = "level") =>
    projectExercises([], [{...seq,difficulty,difficultyScale,metadata}], "self", 1).rows[0];
  it("keeps all historical levels, including old levels that coincide with anchors", () => {
    for(let level=1;level<=20;level++){
      expect(view({steps:8},level).level).toBe(level);
      expect(view({sequenceVersion:2,steps:8},level).level).toBe(level);
      expect(view({sequenceVersion:1,steps:8},level).level).toBe(level===16 ? 6 : level);
    }
  });
  it("only projects verified direct touch rows, including partial and reverse practice",()=>{
    const meta = {sequenceVersion:1,steps:8,correctCount:7};
    for(const reverse of [true,false])
      expect(view({...meta,reverse})).toMatchObject({level:6,value:88,mode:"touch"});
    for(const change of [{steps:9},{steps:7},{steps:8.1},{steps:"8"},{sequenceVersion:"1"},
      {mode:"voice"},{responseMode:"audio"},{response_mode:"mixed"}])
      expect(view({...meta,...change}).level).toBe(16);
    expect(view(meta,16,"tier").level).toBe(16);
    expect(projectExercises([], [{...seq,metadata:meta,activityType:"number_memory"}],"self",1).rows[0].level).toBe(16);
  });
});
