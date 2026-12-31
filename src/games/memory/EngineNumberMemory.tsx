import type {EngineStep} from "../shared/engineSession";
import {ScheduledForward} from "./ForwardNumberGame";
export default function EngineNumberMemory({engineStep:step,onEngineTrace,onExit}:{
 engineStep:EngineStep;onEngineTrace:(raw:unknown)=>void|Promise<void>;onExit:()=>void;
}){
 const c=step.content,digits=c?.payload?.digits;
 if(step.completed||step.activity_key!=="number_memory"||step.level!==2||c?.content_version!=="number_memory_forward_v1"||
    c.language!=="en"||typeof digits!=="string"||!/^\d{4}$/.test(digits))return <button onClick={onExit}>Go back</button>;
 return <ScheduledForward key={c.id} digits={digits} onTrace={answer=>void onEngineTrace({answer})} onExit={onExit}/>;
}