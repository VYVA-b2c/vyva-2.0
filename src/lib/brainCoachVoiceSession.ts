import { apiFetch } from "@/lib/queryClient";

export type VoicePracticeEvent = "listening" | "answering" | "transcription_failed" | "disconnected" | "reconnected";
export type BrainCoachVoiceStep = {
  step_index: number;
  content: {
    language: string;
    payload: {
      prompt: string;
      answer_kind: "digits" | "count" | "short_answer" | "questions";
      questions: {id:string;question:string}[];
      voice_lines?: { greeting?:string; retry?:string; transition?:string; closing?:string };
    };
  };
};
type Step = BrainCoachVoiceStep;
export type VoiceAnswerFeedback = "correct" | "partly_correct" | "incorrect" | "unavailable";
type SessionResponse = { session: {id:string;language?:string;completed_at?:string|null;abandoned?:boolean}; step?:Step|null; next_step?:Step|null; recorded_step?:{feedback?:VoiceAnswerFeedback} };
type Post = (path:string,body:unknown,keepalive?:boolean)=>Promise<SessionResponse>;
type Raw = { answer: string|number|null } | { answers: Record<string,string|number|null> };
const identifier = () => globalThis.crypto.randomUUID();

export function deviceType(): string {
  const ua = navigator.userAgent;
  return /iPad|iPhone|iPod/i.test(ua) || (/Mac/i.test(ua)&&navigator.maxTouchPoints>1) ? "ios" : /Android/i.test(ua) ? "android" : "web";
}
export async function postVoiceSession(path:string,body:unknown,keepalive=false):Promise<SessionResponse> {
  const json=JSON.stringify(body);
  // Serialize once: retries reuse the same client_result_id or client_event_id.
  for(let n=0;n<3;n++) {
    let response:Response;
    try { response=await apiFetch("/api/brain-coach/sessions"+path,{method:"POST",headers:{"Content-Type":"application/json"},body:json,keepalive,signal:AbortSignal.timeout(10_000)}); }
    catch { if(n===2) throw Error("voice_session_unavailable"); continue; }
    if(response.ok) return await response.json() as SessionResponse;
    if(response.status<500&&response.status!==429) throw Error("voice_session_rejected");
  }
  throw Error("voice_session_unavailable");
}
function rawAnswer(value:unknown):value is string|number|null {
  // eslint-disable-next-line no-control-regex -- deliberately rejects control characters in member speech
  return value===null||(typeof value==="number"&&Number.isSafeInteger(value)&&Math.abs(value)<=1_000_000)||(typeof value==="string"&&value.length<=80&&value.trim().length>0&&!/[\r\n\u0000-\u001f]/.test(value)&&value.trim().split(/\s+/).length<=12);
}
export function shapeVoiceAnswer(step:Step, params:Record<string,unknown>):Raw {
  const kind=step.content.payload.answer_kind;
  if(kind==="questions"){
    let value=params.answers;
    if(typeof value==="string"){
      try { value=JSON.parse(value); } catch { throw Error("raw_answers_required"); }
    }
    const keys=step.content.payload.questions.map(q=>q.id);
    if(Array.isArray(value)){
      if(value.length!==keys.length||value.some(answer=>!rawAnswer(answer)))throw Error("raw_answers_required");
      return {answers:Object.fromEntries(keys.map((key,index)=>[key,value[index] as string|number|null]))};
    }
    if(!value||typeof value!=="object")throw Error("raw_answers_required");
    const source=value as Record<string,unknown>;
    if(Object.keys(source).length!==keys.length||keys.some(key=>!Object.prototype.hasOwnProperty.call(source,key)||!rawAnswer(source[key])))throw Error("raw_answers_required");
    return {answers:Object.fromEntries(keys.map(key=>[key,source[key] as string|number|null]))};
  }
  let answer=params.answer;
  if(kind==="digits"&&answer!==null){
    // Realtime tool calls may encode a clearly heard digit sequence as 869,
    // "8 6 9", or "8, 6, 9". Keep only structural separators out of the
    // server contract; never extract digits from conversational text.
    if(typeof answer==="number"&&Number.isSafeInteger(answer)&&answer>=0)answer=String(answer);
    else if(typeof answer==="string"&&/^[0-9][0-9 ,;-]*[0-9]$|^[0-9]$/.test(answer.trim()))answer=answer.replace(/[^0-9]/g,"");
  }
  if(!rawAnswer(answer)|| (answer!==null&&kind==="digits"&&(typeof answer!=="string"||!/^[0-9]{1,40}$/.test(answer))) || (answer!==null&&kind==="count"&&(typeof answer!=="number"||answer<0)))throw Error("raw_answer_required");
  return {answer};
}

/** The voice provider supplies short, structured answers through client tools.
 * Never call this controller with transcript callbacks or audio. The API owns scoring. */
export class BrainCoachVoiceSession {
  private id:string|null=null;
  private step:Step|null=null;
  private attempt:string|null=null;
  private program:string|null=null;
  private queue:Promise<unknown>=Promise.resolve();
  private timer:ReturnType<typeof setTimeout>|null=null;
  private disconnected=false;
  private finished=false;
  private closing=false;
  private lastEvent:VoicePracticeEvent|null=null;
  private pendingEvents:{path:string;body:unknown}[]=[];
  constructor(private readonly post:Post=postVoiceSession,private readonly device:()=>string=deviceType,private readonly newId:()=>string=identifier,private readonly timeoutMs=300_000) {}
  private serial<T>(work:()=>Promise<T>):Promise<T>{
    const next=this.queue.then(work,work);this.queue=next.catch(()=>{});return next;
  }
  private arm(ms=this.timeoutMs){if(this.timer)clearTimeout(this.timer);this.timer=setTimeout(()=>{void this.abandon().catch(()=>{});},ms);}
  private clear(){if(this.timer)clearTimeout(this.timer);this.timer=null;}
  private path(suffix:string){if(!this.id)throw Error("no_voice_session");return "/"+this.id+suffix;}
  private async flushEvents(){
    while(this.pendingEvents.length){
      const event=this.pendingEvents[0]!;
      await this.post(event.path,event.body);
      this.pendingEvents.shift();
    }
  }
  private async event(type:VoicePracticeEvent,repeat=false){
    if(!this.id||this.finished)return;
    if(repeat||this.lastEvent!==type){
      this.pendingEvents.push({path:this.path("/events"),body:{type,client_event_id:this.newId(),occurred_at:new Date().toISOString(),...(this.step?{step_index:this.step.step_index}:{})}});
      this.lastEvent=type;
    }
    // A failed event stays queued with the original id for the next delivery.
    try{await this.flushEvents();}catch{/* do not block practice on dashboard telemetry */}
  }
  start(program:string){
    return this.serial(async()=>{
      if(this.closing)throw Error("voice_session_closing");
      if(this.finished){this.id=null;this.step=null;this.attempt=null;this.program=null;this.finished=false;this.lastEvent=null;this.pendingEvents=[];}
      if(this.program&&this.program!==program)throw Error("voice_session_already_started");
      this.program=program;this.attempt??=this.newId();
      const result=await this.post("",{program_key:program,mode:"voice",device_type:this.device(),client_result_id:this.attempt});
      this.id=result.session.id;this.step=result.step??null;
      if(result.session.completed_at||result.session.abandoned){this.finished=true;this.clear();return {done:true,step:null};}
      this.arm();
      if(this.disconnected){this.disconnected=false;await this.event("reconnected");}
      if(!this.step){await this.complete();return {done:true,step:null};}
      await this.event("listening");return {done:false,step:this.step};
    });
  }
  submit(index:number,params:Record<string,unknown>){
    return this.serial(async()=>{
      if(this.closing||this.finished||!this.step||this.step.step_index!==index)throw Error("voice_step_not_current");
      const raw=shapeVoiceAnswer(this.step,params);
      const body={raw_response:raw};
      this.arm();await this.event("answering");
      await this.post(this.path("/steps/"+index),body);
      const result=await this.post(this.path("/steps/"+index+"/details"),body);
      this.step=result.next_step??null;
      const feedback=result.recorded_step?.feedback??"unavailable";
      if(!this.step){await this.complete();return {done:true,step:null,feedback};}
      await this.event("listening");return {done:false,step:this.step,feedback};
    });
  }
  private async complete(){
    try { await this.flushEvents(); } catch { /* telemetry is best effort */ }
    await this.post(this.path("/complete"),{});
    this.finished=true;this.clear();this.pendingEvents=[];
  }
  stage(type:VoicePracticeEvent){
    return this.serial(async()=>{
      if(!this.id||this.finished||this.closing)return;
      if(type==="disconnected"){if(this.disconnected)return;this.disconnected=true;this.arm(60_000);}
      else if(type==="reconnected"){if(!this.disconnected)return;this.disconnected=false;this.arm();}
      else if(!this.disconnected)this.arm();
      await this.event(type,type==="transcription_failed");
    });
  }
  abandon(keepalive=false){
    this.closing=true;this.clear();
    return this.serial(async()=>{
      try {
        if(!this.id&&this.attempt&&this.program){
          const result=await this.post("",{program_key:this.program,mode:"voice",device_type:this.device(),client_result_id:this.attempt},keepalive);
          this.id=result.session.id;this.finished=!!result.session.completed_at||!!result.session.abandoned;
        }
        if(this.id&&!this.finished){
          try { await this.flushEvents(); } catch { /* best effort */ }
          await this.post(this.path("/abandon"),{},keepalive);this.finished=true;
        }
      } finally {
        this.clear();this.closing=false;
        if(this.finished){this.id=null;this.step=null;this.attempt=null;this.program=null;this.pendingEvents=[];this.lastEvent=null;this.disconnected=false;}
      }
    });
  }
}
