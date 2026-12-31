import {describe,it,expect} from 'vitest';
import {present,grade,eligible} from './memoryScheduled';
import {storyDrafts} from '../lib/brainCoach/storyComposite';
import {spatialDrafts} from '../lib/brainCoach/core/scoring/spatialBank';
import {connectionsTouch} from '../lib/brainCoach/core/scoring/connectionsTouch';
import type {ContentItem} from '../lib/brainCoach/core/types';
describe('scheduled memory',()=>{
 for(const bank of [storyDrafts(),spatialDrafts(),connectionsTouch.drafts()]) {
  const name=bank[0].activity_key;
  it(name+' binds native level and language and keeps answer keys private',()=>{
   const entries=bank.map(r=>({activityKey:r.activity_key,contentVersion:r.content_version,level:r.level,language:r.language,payload:r.payload,id:'test',isActive:true} as ContentItem))
   const valid=entries.filter(item=>eligible(name,item,'en',2));
   expect(valid.length).toBe(name==='story_recall'?16:name==='association_memory'?6:2);
   const item=valid[0];
   expect(eligible(name,item,'fr',2)).toBe(false);
   expect(eligible(name,item,'en',1)).toBe(false);
   expect(eligible(name,{...item,isActive:false},'en',2)).toBe(false);
   expect(JSON.stringify(present(item))).not.toMatch(/"answerIndex"|"solutions"|"keyFacts"/);
   expect(()=>grade(item,{score:100})).toThrow();
  });
 }
});
import {forwardBank} from "../lib/brainCoach/core/scoring/numberMemory";
it("serves four digits at level two and accepts one forward answer",()=>{
 const payload=forwardBank()[0];
 const item={id:'test',activityKey:'number_memory',level:2,language:'en',payload,contentVersion:'number_memory_forward_v1',isActive:true} as ContentItem;
 expect(eligible('number_memory',item,'en',2)).toBe(true);
 expect(payload.digits.length).toBe(4);
 expect(grade(item,{answer:payload.digits}).accuracyPct).toBe(100);
 expect(grade(item,{answer:""}).accuracyPct).toBe(0);
 expect(()=>grade(item,{answer:"12"})).toThrow();
 expect(()=>grade(item,{answers:[payload.digits]})).toThrow();
});
