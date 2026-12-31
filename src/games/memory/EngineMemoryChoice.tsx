import {useLanguage} from "@/i18n";
import {choiceVersions,choiceKey,validChoices} from "../../../shared/memoryChoice";
import {numberLocale} from "../../../shared/numberMemoryTouch";
import type {EngineStep} from "../shared/engineSession";
import ConnectionsGame from "./ConnectionsGame";

type Props={userId:string;engineStep:EngineStep;onEngineTrace:(raw:unknown)=>void|Promise<void>;onExit:()=>void};

export default function EngineMemoryChoice({userId,engineStep,onEngineTrace,onExit}:Props){
  const {t}=useLanguage();
  const {activity_key:key,content,level}=engineStep;
  const p=content?.payload;
  const exit=<button type="button" className="p-4 underline" onClick={onExit}>{t("brainCoach.runner.back","Go back")}</button>;
  const unavailable=<div role="alert">{t("brainCoach.runner.unavailable","This activity is unavailable.")}{exit}</div>;
  if(!userId || engineStep.completed || !choiceKey(key) || !p || !content || content.content_version!==choiceVersions[key] ||
     !numberLocale(content.language) || p.locale!==content.language || typeof p.source_legacy_level!=="number" ||
     !Number.isInteger(p.source_legacy_level) || level<1 || level>5 || p.source_legacy_level!==level ||
     typeof p.source_variant_id!=="string" || !p.source_variant_id.startsWith(key+"-l"+p.source_legacy_level+"-") ||
     !validChoices(p.questions)) return unavailable;
  const id=JSON.stringify([userId,content.id,content.content_version,engineStep.step_index]);
  if(key==="association_memory"){
    if(p.roundVersion!=="connections_v2" || !Array.isArray(p.connections) || !p.connections.length ||
       !Array.isArray(p.resetNumbers)) return unavailable;
    return <div key={id}>{exit}<ConnectionsGame
      plan={{gameType:key,level:p.source_legacy_level,variantId:p.source_variant_id,reasonLabel:""}}
      localizedVariant={{title:"",prompt:"",payload:p}} language={content.language}
      userId={userId} cognitiveDomain="associative_memory" actionLoading={null} onBack={onExit}
      onOpenSameGame={onExit} onEngineTrace={onEngineTrace}/></div>;
  }
  return unavailable;
}
