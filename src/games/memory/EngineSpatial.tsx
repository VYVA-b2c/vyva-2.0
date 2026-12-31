import SpatialNavigator from "../SpatialNavigator";
import {numberLocale} from "../../../shared/numberMemoryTouch";
import {SPATIAL_VERSION,spatialStudySeconds} from "../../../shared/spatialStudy";
import {useLanguage} from "@/i18n";
import type {EngineStep} from "../shared/engineSession";

export default function EngineSpatial({userId,engineStep,onEngineTrace,onExit}:{
  userId:string;engineStep:EngineStep;onEngineTrace:(raw:unknown)=>void|Promise<void>;onExit:()=>void;
}){
  const {t}=useLanguage();
  const c=engineStep.content,p=c?.payload;
  if(!userId||engineStep.completed||engineStep.activity_key!=="spatial_navigator"||!p||
     !numberLocale(c.language)||p.language!==c.language||c.content_version!==SPATIAL_VERSION||
     !Array.isArray(p.route_nodes)||p.route_nodes.length!==p.step_count||
     typeof p.memorise_seconds!=="number"||p.memorise_seconds!==spatialStudySeconds(p.grid_rows,p.grid_cols)||
     p.difficulty_tier!==engineStep.level){
    return <button onClick={onExit}>{t("brainCoach.runner.back","Go back")}</button>;
  }
  return <SpatialNavigator key={c.id} userId={userId} engineMap={p} onEngineTrace={onEngineTrace} onExit={onExit}/>;
}
