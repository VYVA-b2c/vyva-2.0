import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import {choiceVersions,validChoices,type ChoiceKey} from "../../../../../shared/memoryChoice.js";
import {NUMBER_LANGUAGES,numberLocale} from "../../../../../shared/numberMemoryTouch.js";
import type {MemoryGameLevel,MemoryGameVariantContent} from "../../../../../src/games/memory/types.js";
import {unscoreable,asObject,type ActivityScorer} from "./types.js";
import type {ContentItem,JsonObject} from "../types.js";

type Definition = {
  view:JsonObject;
  solutions:number[];
  exposure:string;
};
export function choiceBank(key:ChoiceKey, build:()=>MemoryGameLevel[],
  project:(content:MemoryGameVariantContent,id:string)=>Definition, editorial:readonly JsonObject[] = []) {
  const version=choiceVersions[key];
  function generate(){
    const entries=new Map<string,{payload:JsonObject;level:number}>();
    for(const {level,variants} of build()) for(const variant of variants) for(const locale of NUMBER_LANGUAGES) {
      const source=variant.content[locale];
      if (!source || variant.level!==level || level<1 || level>20) throw Error("Invalid choice source");
      const {view,solutions,exposure}=project(source,variant.id);
      const questions=view.questions;
      if(!validChoices(questions) || solutions.length!==questions.length ||
        solutions.some((x,i)=>!Number.isInteger(x)||x<0||x>=questions[i].options.length)) throw Error("Invalid choices");
      const id=locale+"/"+variant.id;
      if(entries.has(id)) throw Error("Duplicate identity");
      const payload=JSON.parse(JSON.stringify({locale,source_variant_id:variant.id,source_legacy_level:level,
        presentation:view,solutions,exposure}));
      entries.set(id,{payload,level:Math.ceil(level/4)});
    }
    const seen=new Set<string>();
    for(const payload of editorial){
      const {locale,source_variant_id:id,source_legacy_level:n,presentation,solutions,exposure}=payload;
      const questions=asObject(presentation)?.questions;
      if(!numberLocale(locale) || typeof id!=="string" || typeof n!=="number" ||
        !Number.isInteger(n) || n<1 || n>20 || !id.startsWith(key+"-l"+n+"-") ||
        !validChoices(questions) || !Array.isArray(solutions) || questions.length!==solutions.length ||
        solutions.some((s,i)=>!Number.isInteger(s)||s<0||s>=questions[i].options.length) ||
        typeof exposure!=="string" || !exposure) throw Error("Invalid editorial content");
      const ref=locale+"/"+id, old=entries.get(ref);
      if(seen.has(ref) || (old ? old.payload.exposure!==exposure : !id.startsWith(key+"-l"+n+"-plan-")))
        throw Error("Invalid editorial identity");
      seen.add(ref);
      entries.set(ref,{payload,level:Math.ceil(n/4)});
    }
    return entries;
  }
  let cache:ReturnType<typeof generate>|undefined;
  const stock=()=>cache??=generate();
  function find(payload:JsonObject,language:string,level?:number) {
    if(!numberLocale(language) || payload.locale!==language || typeof payload.source_variant_id!=="string") return null;
    const row=stock().get(language+"/"+payload.source_variant_id);
    if(!row || (level!==undefined && row.level!==level) || !isDeepStrictEqual(row.payload,payload)) return null;
    return row.payload;
  }
  const score:ActivityScorer=({payload,language},raw)=>{
    const row=find(payload,language);
    const trace=asObject(raw);
    const answers=trace?.answers;
    if(!row || !trace || Object.keys(trace).length!==1 || !Array.isArray(answers)) return unscoreable("Invalid trace");
    const questions=(row.presentation as JsonObject).questions;
    if(!validChoices(questions) || answers.length!==questions.length || !questions.every((q,i)=>
      (key==="association_memory" && answers[i]===null) ||
      (Number.isInteger(answers[i]) && answers[i]>=0 && answers[i]<q.options.length))) return unscoreable("Invalid selections");
    const correct=(row.solutions as number[]).filter((solution,i)=>solution===answers[i]).length;
    const accuracyPct=Math.round(correct/questions.length*100);
    return {accuracyPct,score:accuracyPct};
  };
  return {
    key,version,score,
    drafts:()=>Array.from(stock().values(),row=>({activity_key:key,level:row.level,language:row.payload.locale,
      payload:JSON.parse(JSON.stringify(row.payload)),content_version:version,is_active:false,reviewed_at:null,reviewed_by:null})),
    valid:(item:ContentItem|null,language:string,level:number)=>!!item && item.activityKey===key && item.isActive &&
      item.level===level && item.language===language && item.contentVersion===version && !!find(item.payload,language,level),
    present:(p:JsonObject):JsonObject|null=>{
      const row=find(p,String(p.locale));
      if(!row)return null;
      const {locale,source_variant_id,source_legacy_level,presentation}=row;
      return structuredClone({locale,source_variant_id,source_legacy_level,...presentation as JsonObject});
    },
  };
}

export function orderedOptions(options:string[],id:string,i:number){
    const order=options.map((_,j)=>j);
    const seed=createHash("sha256").update(id+"/"+i).digest();
    for(let j=order.length-1;j>0;j--){
      const k=seed[j]%(j+1);
      [order[j],order[k]]=[order[k],order[j]];
    }
    return order.map(j=>options[j]);
}
