import {useLanguage} from "@/i18n";
import type {EngineStep} from "../shared/engineSession";
import StoryRecallGame from "./StoryRecallGame";
export default function ScheduledStory({engineStep:step,userId,onEngineTrace,onExit}:{
 engineStep:EngineStep;userId:string;onEngineTrace:(raw:unknown)=>void|Promise<void>;onExit:()=>void;
}){
 const {t}=useLanguage();
 const c=step.content,p=c?.payload;
 if(!p||!c||step.activity_key!=="story_recall"||step.completed||step.level!==2||c.language!=="en"||
  c.content_version!=="story-retell-v2-touch-1"||p.source_legacy_level!==step.level||
  typeof p.source_variant_id!=="string"||typeof p.story!=="string"||!Array.isArray(p.choiceQuestions)||
  !p.choiceQuestions.length||p.choiceQuestions.some(q=>!q||typeof q.prompt!=="string"||!Array.isArray(q.options)||q.options.length<2||"answerIndex" in q)||
  "keyFacts" in p)return <button onClick={onExit}>{t("brainCoach.runner.back","Go back")}</button>;
 return <StoryRecallGame key={c.id} userId={userId} language="en" t={t} cognitiveDomain="comprehension_memory"
  plan={{gameType:"story_recall",level:step.level,variantId:p.source_variant_id,reasonLabel:""}}
  localizedVariant={{title:String(p.title),prompt:String(p.prompt),payload:p}} gamePrompt={String(p.prompt)}
  onScheduledTrace={onEngineTrace} onBack={onExit} onOpenRecommended={onExit} onOpenNextLevel={onExit} onOpenSameGame={onExit} actionLoading={null}/>;
}