import assert from "node:assert/strict";
import { projectExercises } from "../server/lib/brainCoach/exerciseResults.ts";

const playedAt = new Date("2026-01-03T11:00:00Z");
const base = {id:"trail",userId:"me",source:"number_trails",activityType:"number_trails",
  difficulty:3,difficultyScale:"level",playedAt,completed:true,score:945,accuracyPct:"90.91"};
const rows = [
  base, {...base,id:"second",score:800},
  {...base,id:"unfinished",abandoned:true},
  {...base,id:"synthetic",metadata:{isSynthetic:true}},
  {...base,id:"foreign",userId:"other"},
  {...base,id:"wellbeing",source:"curious_minds",activityType:"curious_minds"},
  {...base,id:"think",source:"think_touch",activityType:"odd_one_out_touch",score:4,
    accuracyPct:"80",metadata:{correct:4,total:5}},
  ...Array.from({length:6},(_,n)=>({...base,id:"seq"+n,source:"memory_game",activityType:"sequence_memory",
    difficulty:1+n*3,metadata:{steps:n+3,sequenceVersion:1},score:88,accuracyPct:"88"})),
] as unknown as Parameters<typeof projectExercises>[1];
const step = {id:"voice",step_id:"exercise",mode:"voice",activity_key:"curious_minds",created_at:playedAt,level:1};
const voice = {sourceSessionId:"voice",userId:"me",source:"voice_program",playedAt,completed:true};
const report = projectExercises([step] as Parameters<typeof projectExercises>[0],rows,"me",500,Date.now(),false,
  [voice,{...voice,sourceSessionId:"other",userId:"other"},{...voice,sourceSessionId:"aborted",abandoned:true}]);
const trails = report.rows.filter(r=>r.activity==="number_trails");
assert.equal(trails.length,3);
assert.equal(trails.find(r=>r.value===945)?.accuracyPct,90.91);
assert.equal(trails.find(r=>r.incomplete)?.value,null);
assert.deepEqual(report.rows.filter(r=>r.activity==="sequence_memory").map(r=>r.level).sort(),[1,2,3,4,5,6]);
assert.equal(report.rows.filter(r=>r.metric==="participation").length,2);
assert.equal(report.rows.filter(r=>r.activity==="voice_practice").length,1);
assert.equal(report.rows.find(r=>r.activity==="odd_one_out_touch")?.accuracyPct,80);
assert.equal(report.rows.filter(r=>r.incomplete).length,2);
assert.equal(projectExercises([],rows,"me",500).rows.some(r=>r.incomplete),false);
assert.doesNotMatch(JSON.stringify(report),/sourceSessionId|userId|metadata|step_id/);
console.log("Unified report contracts passed");
