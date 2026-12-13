import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { buildTouchMemoryRows, TOUCH_MEMORY_CONTENT_VERSION } from "./bc-stage-touch-memory-content";
import { scoreStep } from "../server/lib/brainCoach/core/scoring/index";

it("scores four staged variants per memory game, language and level", () => {
  const script=readFileSync(new URL("./bc-memory-coverage.sql",import.meta.url),"utf8");
  expect(script).toContain(TOUCH_MEMORY_CONTENT_VERSION);
  const picks=new Set([...script.matchAll(/\('([a-z_]+)',([1-5]),'([a-z0-9_-]+)'\)/g)]
    .map(([,activity,level,id])=>[activity,level,id].join("/")));
  expect(picks.size).toBe(60);
  const counts=new Map<string,number>();
  for (const {activity_key:activity,language,level,payload:p} of buildTouchMemoryRows()) {
    if(language==="it" || !picks.has([activity,level,p.source_variant_id].join("/"))) continue;
    const key=[activity,language,level].join("/");
    const raw=activity==="word_recall" ? {selected_words:p.words} :
      activity==="memory_match" ? {reveals:(p.pair_items as {id:string}[]).flatMap(({id})=>[id,id])} :
      {taps:p.reverse ? [...p.sequence as string[]].reverse() : p.sequence};
    const input={activityKey:activity,language,params:{},assets:[],payload:p};
    expect(scoreStep({...input,raw}).accuracyPct,key+" "+p.source_variant_id).toBe(100);
    const empty={selected_words:[],reveals:[],taps:[]};
    expect(scoreStep({...input,raw:empty}).accuracyPct,key).not.toBe(100);
    counts.set(key,(counts.get(key)??0)+1);
  }
  expect(counts.size).toBe(75);
  expect([...new Set(counts.values())]).toEqual([4]);
});
