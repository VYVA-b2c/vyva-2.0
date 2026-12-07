import { describe, expect, it } from "vitest";
import { BrainCoachVoiceRunner, rawAnswerFromTranscript } from "./runner";
import type { BrainCoachVoiceStep } from "@/lib/brainCoachVoiceSession";
import type { BrainCoachConnectionState, VoiceProvider } from "./types";

const voiceLines = { greeting:"Begin.", retry:"Again.", transition:"Next.", closing:"Complete." };
const step = (index:number, kind:BrainCoachVoiceStep["content"]["payload"]["answer_kind"]="digits"):BrainCoachVoiceStep => ({
  step_index:index,
  content:{ language:"en-GB", payload:{ prompt:`Prompt ${index}`, answer_kind:kind, questions:[], voice_lines:voiceLines } },
});

class FakeProvider implements VoiceProvider {
  spoken:string[]=[];
  closed=false;
  callback:(state:BrainCoachConnectionState)=>void=()=>{};
  constructor(private readonly heard:(string|null)[]=[]) {}
  onConnection(cb:(state:BrainCoachConnectionState)=>void){this.callback=cb;}
  async connect(){this.callback("disconnected");this.callback("reconnected");}
  async say(text:string){this.spoken.push(text);}
  async listen(){return this.heard.shift()??null;}
  async close(){this.closed=true;}
}

class FakeSession {
  submitted:{index:number;params:Record<string,unknown>}[]=[];
  stages:string[]=[];
  abandoned=false;
  constructor(private readonly steps:BrainCoachVoiceStep[]) {}
  async start(){return {done:false,step:this.steps[0]??null};}
  async submit(index:number,params:Record<string,unknown>){
    this.submitted.push({index,params});
    return {done:index>=this.steps.length-1,step:this.steps[index+1]??null};
  }
  async stage(type:string){this.stages.push(type);}
  async abandon(){this.abandoned=true;}
}

describe("VYVA Brain Coach voice runner",()=>{
  it("runs the server-owned sequence and submits raw answers only",async()=>{
    const provider=new FakeProvider(["1 2 3", "4"]);
    const session=new FakeSession([step(0),step(1,"count")]);
    await new BrainCoachVoiceRunner(provider,session as never).run("pilot");
    expect(session.submitted).toEqual([
      {index:0,params:{answer:"123"}},
      {index:1,params:{answer:4}},
    ]);
    expect(provider.spoken).toEqual(["Begin.","Prompt 0","Next.","Prompt 1","Complete."]);
    expect(provider.closed).toBe(true);
  });

  it("asks once more, then records transcription failure and null",async()=>{
    const provider=new FakeProvider([null,null]);
    const session=new FakeSession([step(0)]);
    await new BrainCoachVoiceRunner(provider,session as never,10).run("pilot");
    expect(provider.spoken).toContain("Again.");
    expect(session.stages).toContain("transcription_failed");
    expect(session.submitted[0]).toEqual({index:0,params:{answer:null}});
  });

  it("maps provider disconnect and reconnect into session events",async()=>{
    const provider=new FakeProvider(["7"]);
    const session=new FakeSession([step(0)]);
    await new BrainCoachVoiceRunner(provider,session as never).run("pilot");
    expect(session.stages.slice(0,2)).toEqual(["disconnected","reconnected"]);
  });

  it("abandons on explicit page exit",async()=>{
    const provider=new FakeProvider();
    const session=new FakeSession([]);
    const runner=new BrainCoachVoiceRunner(provider,session as never);
    await runner.stop(true);
    expect(session.abandoned).toBe(true);
    expect(provider.closed).toBe(true);
  });

  it("does not turn a conversational phrase into a count",()=>{
    expect(rawAnswerFromTranscript("count","I think four")).toBeNull();
    expect(rawAnswerFromTranscript("short_answer","Liz at the market")).toBe("Liz at the market");
  });
});
