import { describe, expect, it, vi } from "vitest";
import { BrainCoachVoiceRunner, rawAnswerFromTranscript } from "./runner";
import type { BrainCoachVoiceStep } from "@/lib/brainCoachVoiceSession";
import type { BrainCoachConnectionState, VoiceProvider } from "./types";

const voiceLines = { greeting:"Begin.", retry:"Again.", transition:"Next.", closing:"Complete." };
const step = (index:number, kind:BrainCoachVoiceStep["content"]["payload"]["answer_kind"]="digits"):BrainCoachVoiceStep => ({
  step_index:index,
  activity_key: index === 0 ? "reverse_digits" : "target_count",
  content:{ language:"en-GB", payload:{ prompt:`Prompt ${index}`, answer_kind:kind, questions:[], voice_lines:voiceLines } },
});

class FakeProvider implements VoiceProvider {
  setMuted = vi.fn<(muted: boolean) => void>();
  spoken:string[]=[];
  closed=false;
  callback:(state:BrainCoachConnectionState)=>void=()=>{};
  connectedWith:{language:string;instructions:string}|null=null;
  constructor(private readonly heard:(string|null)[]=[]) {}
  onConnection(cb:(state:BrainCoachConnectionState)=>void){this.callback=cb;}
  async connect(opts:{language:string;instructions:string}){this.connectedWith=opts;this.callback("disconnected");this.callback("reconnected");}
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
    expect(provider.spoken).toEqual([
      "Begin.", "Exercise 1: reverse digits.", "Prompt 0",
      "Exercise 2: target counting.", "Prompt 1", "Complete.",
    ]);
    expect(provider.closed).toBe(true);
  });

  it("asks once more, then fails closed without submitting or advancing",async()=>{
    const provider=new FakeProvider([null,null]);
    const session=new FakeSession([step(0)]);
    await expect(new BrainCoachVoiceRunner(provider,session as never,10).run("pilot"))
      .rejects.toThrow("brain_coach_voice_answer_unheard");
    expect(provider.spoken).toContain("Again.");
    expect(session.stages).toContain("transcription_failed");
    expect(session.submitted).toHaveLength(0);
    expect(session.abandoned).toBe(true);
  });

  it("retries a heard but unparseable answer before advancing", async () => {
    const provider = new FakeProvider(["maybe seven", "seven"]);
    const session = new FakeSession([step(0)]);
    await new BrainCoachVoiceRunner(provider, session as never).run("pilot");
    expect(provider.spoken).toContain("Again.");
    expect(session.stages).toContain("transcription_failed");
    expect(session.submitted).toEqual([{ index: 0, params: { answer: "7" } }]);
  });

  it("keeps the transport muted until listening, including while a prompt is playing", async () => {
    const provider = new FakeProvider(["2"]);
    const session = new FakeSession([step(0)]);
    const onMicMuted = vi.fn();
    const runner = new BrainCoachVoiceRunner(provider, session as never, 50, () => {}, onMicMuted);
    vi.spyOn(provider, "say").mockImplementation(async () => {
      expect(provider.setMuted).toHaveBeenLastCalledWith(true);
      expect(runner.setMuted(false)).toBe(true);
      expect(provider.setMuted).toHaveBeenLastCalledWith(true);
    });
    const turnOrder:string[]=[];
    provider.setMuted.mockImplementation(muted => { if (!muted) turnOrder.push("microphone-open"); });
    vi.spyOn(provider, "listen").mockImplementation(async () => {
      expect(provider.setMuted).toHaveBeenLastCalledWith(true);
      turnOrder.push("transcript-armed");
      return "2";
    });

    expect(runner.setMuted(false)).toBe(false);
    expect(provider.setMuted).not.toHaveBeenCalled();
    await runner.run("pilot");
    expect(onMicMuted.mock.calls).toEqual(provider.setMuted.mock.calls);
    const calls = provider.setMuted.mock.calls.length;
    expect(runner.setMuted(false)).toBe(false);
    expect(provider.setMuted).toHaveBeenCalledTimes(calls);
    expect(provider.setMuted).toHaveBeenLastCalledWith(true);
    expect(turnOrder.indexOf("transcript-armed")).toBeLessThan(turnOrder.indexOf("microphone-open"));
  });

  it("locks provider guidance to the step language", async () => {
    const provider = new FakeProvider(["7"]);
    const frenchStep = step(0);
    frenchStep.content.language = "fr-FR";
    await new BrainCoachVoiceRunner(provider, new FakeSession([frenchStep]) as never).run("pilot");
    expect(provider.connectedWith).toEqual({
      language: "fr-FR",
      instructions: expect.stringContaining("Parlez seulement en français"),
    });
  });

  it("cancels a muted answer and keeps the retry silent until the member unmutes", async () => {
    const provider = new FakeProvider();
    const session = new FakeSession([step(0)]);
    const runner = new BrainCoachVoiceRunner(provider, session as never);
    let finishListen: ((answer: string | null) => void) | undefined;
    let transportMuted = true;
    const listen = vi.spyOn(provider, "listen").mockImplementation(() =>
      new Promise(resolve => { finishListen = resolve; })
    );
    provider.setMuted.mockImplementation(muted => {
      const wasOpen = !transportMuted;
      transportMuted = muted;
      if (muted && wasOpen && finishListen) {
        finishListen(null);
        finishListen = undefined;
      }
    });

    const run = runner.run("pilot");
    await vi.waitFor(() => expect(listen).toHaveBeenCalledTimes(1));
    expect(runner.setMuted(true)).toBe(true);
    await vi.waitFor(() => expect(listen).toHaveBeenCalledTimes(2));
    expect(provider.spoken).toEqual(["Begin.", "Exercise 1: reverse digits.", "Prompt 0", "Again."]);
    expect(provider.setMuted).toHaveBeenLastCalledWith(true);
    expect(session.submitted).toHaveLength(0);
    expect(runner.setMuted(false)).toBe(true);
    expect(provider.setMuted).toHaveBeenLastCalledWith(false);
    finishListen?.("8");
    await run;
    expect(provider.setMuted).toHaveBeenLastCalledWith(true);
    expect(session.submitted).toEqual([{ index: 0, params: { answer: "8" } }]);
  });

  it("re-mutes both listen windows when neither yields an answer", async () => {
    const provider = new FakeProvider([null, null]);
    const session = new FakeSession([step(0)]);
    await expect(new BrainCoachVoiceRunner(provider, session as never).run("pilot"))
      .rejects.toThrow("brain_coach_voice_answer_unheard");
    expect(provider.setMuted.mock.calls.flat()).toEqual([true, false, true, false, true]);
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

  it("preserves spoken digits, their order and leading zeroes for scoring", () => {
    expect(rawAnswerFromTranscript("digits", "One, two, three.")).toBe("123");
    expect(rawAnswerFromTranscript("digits", "three, five and two")).toBe("352");
    expect(rawAnswerFromTranscript("digits", "3-5-2")).toBe("352");
    expect(rawAnswerFromTranscript("digits", "one-two-three")).toBe("123");
    expect(rawAnswerFromTranscript("digits", "tres, cinco y dos")).toBe("352");
    expect(rawAnswerFromTranscript("digits", "Mi respuesta es: tres, cinco y dos.")).toBe("352");
    expect(rawAnswerFromTranscript("digits", "Los dígitos son tres, cinco y dos.")).toBe("352");
    expect(rawAnswerFromTranscript("digits", "trois, cinq et deux")).toBe("352");
    expect(rawAnswerFromTranscript("digits", "Je dirais zéro, un et neuf")).toBe("019");
    expect(rawAnswerFromTranscript("digits", "zero 2 nine")).toBe("029");
    expect(rawAnswerFromTranscript("digits", "007")).toBe("007");
    expect(rawAnswerFromTranscript("digits", "one or two")).toBeNull();
    expect(rawAnswerFromTranscript("count", "Four.")).toBe(4);
    expect(rawAnswerFromTranscript("count", "There were twelve.")).toBe(12);
    expect(rawAnswerFromTranscript("count", "Creo que había doce.")).toBe(12);
    expect(rawAnswerFromTranscript("count", "Creo que hay veintitrés veces.")).toBe(23);
    expect(rawAnswerFromTranscript("count", "La respuesta es treinta y dos.")).toBe(32);
    expect(rawAnswerFromTranscript("count", "ciento veintitrés")).toBe(123);
    expect(rawAnswerFromTranscript("count", "treinta manzanas")).toBeNull();
    expect(rawAnswerFromTranscript("count", "tres o cinco")).toBeNull();
    expect(rawAnswerFromTranscript("count", "Je pense que la réponse est douze.")).toBe(12);
    expect(rawAnswerFromTranscript("count", "J'en ai compté deux.")).toBe(2);
    expect(rawAnswerFromTranscript("count", "Il y en avait quatre.")).toBe(4);
    expect(rawAnswerFromTranscript("count", "deux fois")).toBe(2);
    expect(rawAnswerFromTranscript("count", "dix-sept")).toBe(17);
    expect(rawAnswerFromTranscript("count", "twenty three")).toBe(23);
    expect(rawAnswerFromTranscript("count", "There were thirty-two.")).toBe(32);
    expect(rawAnswerFromTranscript("count", "I think one hundred and two.")).toBe(102);
    expect(rawAnswerFromTranscript("count", "one two")).toBeNull();
    expect(rawAnswerFromTranscript("count", "twenty apples")).toBeNull();
    expect(rawAnswerFromTranscript("count", "-4")).toBeNull();
  });

  it("accepts a bounded natural count but rejects unrelated words",()=>{
    expect(rawAnswerFromTranscript("count","I think four")).toBe(4);
    expect(rawAnswerFromTranscript("count","I think four apples")).toBeNull();
    expect(rawAnswerFromTranscript("short_answer","Liz at the market")).toBe("Liz at the market");
  });
});
