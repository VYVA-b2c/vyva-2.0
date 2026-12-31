import {isDeepStrictEqual} from 'node:util';
import {buildStoryRecallLevels,type StoryRecallPayload} from '../../../src/games/memory/storyRecallData.js';
import {NUMBER_LANGUAGES,numberLocale} from '../../../shared/numberMemoryTouch.js';
import {storyMetrics} from '../../../shared/storyMetrics.js';

export const storyVersion="story-retell-v2-touch-1";
const corpus=buildStoryRecallLevels().flatMap(({level,variants})=>variants.flatMap(variant=>NUMBER_LANGUAGES.map(language=>{
 const {title,prompt,payload}=variant.content[language];
 const body=payload as StoryRecallPayload;
 return {activity_key:"story_recall",language,level:Math.ceil(level/4),content_version:storyVersion,
   payload:{title,prompt,body,source_variant_id:variant.id,source_legacy_level:level,exposure:body.storyId}};
})));
export function storyDrafts(){
 return corpus.map(row=>({...structuredClone(row),is_active:false,reviewed_at:null,reviewed_by:null}));
}
type Row=typeof corpus[number];
type Eligible=Row & {is_active:boolean;reviewed_at:string|null;reviewed_by:string|null};
export type StoryOwner={product:"v2"|"os";workspace:string;member:string};
export type StoryPin={owner:StoryOwner;row:Eligible;startedAt:number;attempt:string};
export type Reviewer=(text:string,facts:string[],language:string)=>Promise<{covered:number[];error:string|null}>;
function validate(row:Eligible,language:string){
 const source=corpus.find(r=>r.language===language&&r.payload.source_variant_id===row.payload.source_variant_id);
 return !!source && row.is_active===true && !!row.reviewed_by?.trim() && !!row.reviewed_at &&
   Number.isFinite(Date.parse(row.reviewed_at)) && row.language===language && row.activity_key===source.activity_key &&
   row.level===source.level && row.content_version===storyVersion && isDeepStrictEqual(row.payload,source.payload);
}
// The caller supplies owner, prior exposures, native baseline and time from its own authenticated store.
export function chooseStory(rows:Eligible[],language:string,baseline:number,difficulty:string,theme:string,seen:ReadonlySet<string>){
 if(!numberLocale(language)||!Number.isInteger(baseline)||baseline<1||baseline>20||
    !["gentle","recommended","stretch"].includes(difficulty))throw Error("Invalid story preference");
 const level=Math.min(20,Math.max(1,baseline+(difficulty==="stretch"?1:difficulty==="gentle"?-1:0)));
 const row=rows.find(r=>r.payload.source_legacy_level===level && !seen.has(r.payload.exposure) &&
   (theme==="surprise"||r.payload.body.themeId===theme) && validate(r,language));
 if(!row)throw Error("No unseen story");
 return structuredClone(row);
}
export function presentStory(row:Eligible){
 if(!validate(row,row.language))throw Error("Unavailable story");
 const {body,title,prompt,source_variant_id:variantId,source_legacy_level:level}=row.payload;
 const {keyFacts,choiceQuestions,...rest}=body;
 return structuredClone({level,variantId,content:{title,prompt,payload:{...rest,factCount:keyFacts.length,
  choiceQuestions:choiceQuestions.map(({prompt,options,kind})=>({prompt,options,kind}))}}});
}
// Keep free text in the originating product. A successful response contains feedback for the owner only.
export async function finishStory(pin:StoryPin,owner:StoryOwner,raw:unknown,review:Reviewer,now=Date.now){
 if(!owner.member || !owner.workspace || !pin.attempt || !isDeepStrictEqual(pin.owner,owner) ||
   !validate(pin.row,pin.row.language)||!Number.isFinite(pin.startedAt)||pin.startedAt>now())throw Error("Unavailable story");
 const {body,source_legacy_level:level}=pin.row.payload;
 const {choiceQuestions:q,keyFacts:facts}=body;
 const data=raw as Record<string,unknown>,answers=data?.answers,text=data?.retellText;
 if(!data || Object.keys(data).length!==2 || !Array.isArray(answers)||answers.length!==q.length||
   !q.every((item,i)=>Number.isInteger(answers[i])&&answers[i]>=0&&answers[i]<item.options.length)||
   typeof text!=="string"||text.length>5000)throw Error("Invalid story response");
 const correctAnswers=q.filter((item,i)=>item.answerIndex===answers[i]).length;
 const result=text.trim()?await review(text.trim(),[...facts],pin.row.language):{covered:[],error:null};
 const covered=new Set(result.covered);
 if(!result.error && (covered.size!==result.covered.length || [...covered].some(i=>!Number.isInteger(i)||i<1||i>facts.length)))throw Error("Invalid retell assessment");
 const scoringMode=result.error?"quiz_fallback" as const:"composite" as const;
 const metrics=storyMetrics({level,startedAt:pin.startedAt,questionCount:q.length,correctQuestionCount:correctAnswers,
   retellScore:{covered_count:covered.size,total_count:facts.length,error:result.error}},now());
 const report={...metrics,activityType:"story_recall",variantId:pin.row.payload.source_variant_id,
   language:pin.row.language,level,version:storyVersion,scoringMode,sourceSessionId:pin.attempt};
 return {report,feedback:{...metrics,correctAnswers,totalQuestions:q.length,scoringMode,
   scoringError:result.error?"Retell unavailable":null,
   coveredFacts:result.error?[]:facts.filter((_,i)=>covered.has(i+1)),
   missedFacts:result.error?[]:facts.filter((_,i)=>!covered.has(i+1))}};
}
