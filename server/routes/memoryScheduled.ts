import type { ContentItem } from "../lib/brainCoach/core/types.js";
import {connectionsTouch} from "../lib/brainCoach/core/scoring/connectionsTouch.js";
import {scoreNumberMemory,validNumberItem} from "../lib/brainCoach/core/scoring/numberMemory.js";
import {validSpatialItem} from "../lib/brainCoach/core/scoring/spatialBank.js";
import {spatialTrace} from "../lib/brainCoach/core/scoring/spatialTrace.js";
import {storyVersion,storyDrafts} from "../lib/brainCoach/storyComposite.js";
import {storyMetrics} from "../../shared/storyMetrics.js";
import {isDeepStrictEqual} from "node:util";

const spans = new Map([["number_memory",1],["association_memory",4],["story_recall",4],["spatial_navigator",2]]);
export const memorySpan=(key:string)=>spans.get(key);
let stories:ReturnType<typeof storyDrafts>|undefined;
function storySource(item:ContentItem) {
  stories??=storyDrafts();
  return stories.find(x=>x.language===item.language&&x.level===item.level&&x.payload.source_variant_id===item.payload.source_variant_id&&isDeepStrictEqual(x.payload,item.payload));
}
export function eligible(key:string,item:ContentItem,language:string,native:number){
 const span=spans.get(key);
 if(!span||!item.isActive||item.activityKey!==key||item.language!==language||item.level!==Math.ceil(native/span)
   ||(key==="spatial_navigator"?item.payload.difficulty_tier:item.payload.source_legacy_level)!==native)return false;
 return key==="story_recall"?item.contentVersion===storyVersion&&!!storySource(item):(key==='association_memory'?connectionsTouch.valid:key==='number_memory'?validNumberItem:validSpatialItem)(item,language,item.level);
}
export function present(item:ContentItem){
 if(item.activityKey==='association_memory')return connectionsTouch.present(item.payload);
 if(item.activityKey!=="story_recall")return item.payload;
 const source=storySource(item);
 if(!source)throw Error();
 const {title,prompt,source_legacy_level,source_variant_id,body}=source.payload;
 const {keyFacts,choiceQuestions,...rest}=body;
 return {title,prompt,source_legacy_level,source_variant_id,...rest,factCount:keyFacts.length,
  choiceQuestions:choiceQuestions.map(({prompt,options,kind})=>({prompt,options,kind}))};
}
// OS must derive fact coverage server-side. The participant trace is never a review.
// Only the signed server can request this operation. No story text crosses products.
export function grade(item:ContentItem,raw:unknown){
 const key=item.activityKey;
 if(key!=="story_recall"){
   const scorer=key==='association_memory'?connectionsTouch.score:key==='number_memory'?scoreNumberMemory:spatialTrace;
   const result=scorer({payload:item.payload,assets:[],language:item.language!,params:{}},raw);
   if(result.accuracyPct===null)throw Error("Invalid Memory answer");
   return result;
 }
 const source=storySource(item);
 if(!source||!raw||typeof raw!=="object"||Object.keys(raw).sort().join()!=="answers,review")throw Error();
 const {answers,review}=raw as {answers:number[],review:{covered:number[],mode:string}};
 const {keyFacts,choiceQuestions:q}=source.payload.body;
 if(!Array.isArray(answers)||answers.length!==q.length||!q.every((x,i)=>Number.isInteger(answers[i])&&answers[i]>=0&&answers[i]<x.options.length)||
    !review||Object.keys(review).sort().join()!=="covered,mode"||!["composite","quiz_fallback"].includes(review.mode)||
    !Array.isArray(review.covered)||new Set(review.covered).size!==review.covered.length||
    review.covered.some(n=>!Number.isInteger(n)||n<1||n>keyFacts.length)||(review.mode==="quiz_fallback"&&review.covered.length))throw Error();
 const metrics=storyMetrics({level:source.payload.source_legacy_level,startedAt:0,questionCount:q.length,
   correctQuestionCount:q.filter((x,i)=>x.answerIndex===answers[i]).length,retellScore:{covered_count:review.covered.length,
   total_count:keyFacts.length,error:review.mode==="quiz_fallback"?"unavailable":null}},0);
 return {accuracyPct:metrics.accuracy,score:null};
}
