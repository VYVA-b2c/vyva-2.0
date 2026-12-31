import type {ContentItem} from "../types.js";
import {buildNumberMemoryLevels, scoreNumberMemoryRounds} from "../../../../../src/games/memory/numberMemoryData.js";
import type {ActivityScorer} from "./types.js";
import {unscoreable} from "./types.js";
const digits=new Set<string>();
for(const level of buildNumberMemoryLevels())for(const variant of level.variants){
 const rounds=variant.content.en.payload.rounds;
 if(Array.isArray(rounds))for(const r of rounds){
   if(r.mode==="forward"&&/^[1-9]\d{3}$/.test(r.digits)&&!/(\d)\1/.test(r.digits)&&
    !"01234567890123456789".includes(r.digits)&&!"98765432109876543210".includes(r.digits))digits.add(r.digits);
 }
}
export const forwardBank=()=>[...digits].sort().map(digits=>({digits,source_legacy_level:2}));
export function validNumberItem(item:ContentItem,language:string,level:number){
 const p=item.payload;
 return item.isActive&&item.activityKey==="number_memory"&&item.contentVersion==="number_memory_forward_v1"&&
   item.language===language&&language==="en"&&level===2&&item.level===level&&p.source_legacy_level===2&&
   typeof p.digits==="string"&&digits.has(p.digits)&&Object.keys(p).length===2;
}
export const scoreNumberMemory:ActivityScorer=({payload},raw)=>{
 const answer=(raw as {answer?:unknown})?.answer;
 if(typeof answer!=="string"||(answer!==""&&!/^\d{4}$/.test(answer))||Object.keys(raw as object).length!==1||
    typeof payload.digits!=="string"||!digits.has(payload.digits))return unscoreable("Invalid Number response");
 const result=scoreNumberMemoryRounds([{id:"forward",mode:"forward",digits:payload.digits,presentationMsPerDigit:0}],[answer]);
 return {accuracyPct:result.accuracy,score:result.accuracy};
};