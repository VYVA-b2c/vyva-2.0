import { expect, it } from "vitest";
import { visualProgress, qualifies, visualLevel } from "./visualProgress";
import type { GameResult } from "./types";
const round = (id:number, mistakes=0): GameResult => ({
  userId:"test",clientResultId:String(id),gameType:"memory_match",cognitiveDomain:"visual_memory",
  variantId:"board"+id,level:1,score:100,accuracy:100,mistakes,durationSeconds:20,
  completedAt:new Date(id*1000).toISOString(),language:"en",
  metadata:{visualVersion:1,pairs:3,attempts:3+mistakes}
});
it.each([3,4,5,6,8])("allows one fewer mismatch than %i pairs",pairs=>{
  expect(qualifies(pairs,pairs-1)).toBe(true);
  expect(qualifies(pairs,pairs)).toBe(false);
});
it("deduplicates retries, skips interrupted and foreign boards, and preserves earned levels",()=>{
  const rows=[round(1),round(1),round(2,2),{...round(3),userId:"other"},{...round(4),metadata:{abandoned:true}}];
  expect(visualProgress("test",rows).counts[1]).toBe(2);
  expect(visualProgress("test",[...rows,round(5,3)]).counts[1]).toBe(0);
  expect(visualProgress("test",[...rows,round(5),round(6,3)]).unlocked).toBe(2);
});
it("retains old pattern boards without awarding a streak",()=>{
  const progress=visualProgress("test",[{...round(1),level:20,metadata:{}}]);
  expect(progress.unlocked).toBe(5);
  expect(progress.counts[5]).toBe(0);
  expect(visualLevel(progress.history,5)).toBe(21);
});
