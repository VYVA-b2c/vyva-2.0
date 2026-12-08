import { describe, expect, it } from "vitest";
import type { BrainCoachVoiceStep } from "@/lib/brainCoachVoiceSession";
import { StudioBrainCoachToolController } from "./studioTools";

const first: BrainCoachVoiceStep = {
  step_index:0,
  content:{
    language:"en-GB",
    payload:{ prompt:"Say these digits back in reverse order. nine, six, eight.", answer_kind:"digits", questions:[] },
  },
};
const second: BrainCoachVoiceStep = {
  step_index:1,
  content:{
    language:"en-GB",
    payload:{ prompt:"A short story.", answer_kind:"questions", questions:[{id:"who",question:"Who was in the story?"}] },
  },
};

class FakeSession {
  starts:string[]=[];
  submissions:{index:number;params:Record<string,unknown>}[]=[];
  stages:string[]=[];
  abandoned=0;
  async start(program:string){this.starts.push(program);return {done:false,step:first};}
  async submit(index:number,params:Record<string,unknown>){
    this.submissions.push({index,params});
    return index === 1 ? {done:true,step:null,feedback:"correct" as const} : {done:false,step:second,feedback:"incorrect" as const};
  }
  async stage(type:string){this.stages.push(type);}
  async abandon(){this.abandoned+=1;}
}

const start = async (tools: StudioBrainCoachToolController) => {
  tools.noteParticipantTurn("yes");
  return tools.invoke("start_brain_coach_session",{program_key:"pilot-program",confirmed_opt_in:true});
};

describe("VYVA Studio Brain Coach client tools",()=>{
  it("starts only the authorised programme and returns the exact server step",async()=>{
    const session=new FakeSession();
    const tools=new StudioBrainCoachToolController("pilot-program",session as never);
    expect(await tools.invoke("start_brain_coach_session",{program_key:"other",confirmed_opt_in:true})).toMatchObject({ok:false});
    expect(await tools.invoke("start_brain_coach_session",{program_key:"pilot-program",confirmed_opt_in:true})).toMatchObject({ok:false,confirmation_required:true});
    tools.noteParticipantTurn("Monday");
    expect(await tools.invoke("start_brain_coach_session",{program_key:"pilot-program",confirmed_opt_in:true})).toMatchObject({ok:false,confirmation_required:true});
    tools.noteParticipantTurn("light background noise");
    expect(await tools.invoke("start_brain_coach_session",{program_key:"pilot-program",confirmed_opt_in:true})).toMatchObject({ok:false,confirmation_required:true});
    tools.noteParticipantTurn();
    const observedTurnResult=await tools.invoke("start_brain_coach_session",{program_key:"pilot-program",confirmed_opt_in:true});
    expect(observedTurnResult).toMatchObject({ok:true,state:"in_progress",step:first});
    expect(session.starts).toEqual(["pilot-program"]);
  });

  it("accepts an exact opt-in transcript when it arrives before the tool call",async()=>{
    const session=new FakeSession();
    const tools=new StudioBrainCoachToolController("pilot-program",session as never);
    const result=await start(tools);
    expect(session.starts).toEqual(["pilot-program"]);
    expect(result).toMatchObject({ok:true,state:"in_progress",step:first});
  });

  it("submits one raw answer shape without transcript, audio or points",async()=>{
    const session=new FakeSession();
    const tools=new StudioBrainCoachToolController("pilot-program",session as never);
    await start(tools);
    expect(await tools.invoke("submit_brain_coach_answer",{step_index:0,answer:"869",transcript:"nine six eight"})).toMatchObject({ok:false});
    expect(await tools.invoke("submit_brain_coach_answer",{step_index:0,answer:"869",answers:{who:"Elsie"}})).toMatchObject({ok:false});
    const result=await tools.invoke("submit_brain_coach_answer",{step_index:0,answer:"869"});
    expect(session.submissions).toEqual([{index:0,params:{answer:"869"}}]);
    expect(result).toMatchObject({ok:true,step:second});
    expect(result.feedback).toBe("incorrect");
    expect(result.spoken_feedback).toBe("Not quite, but good try.");
    expect(result.guidance).toContain("exactly once");
    expect(JSON.stringify(result)).not.toMatch(/transcript|audio|points|score/i);
  });

  it("maps a single story response to the exact returned question id",async()=>{
    const session=new FakeSession();
    const tools=new StudioBrainCoachToolController("pilot-program",session as never);
    await start(tools);
    await tools.invoke("submit_brain_coach_answer",{step_index:0,answer:"869"});
    const result=await tools.invoke("submit_brain_coach_answer",{step_index:1,answer:"Elsie"});
    expect(session.submissions[1]).toEqual({index:1,params:{answers:{who:"Elsie"}}});
    expect(result).toMatchObject({ok:true,state:"completed",done:true,feedback:"correct"});
    expect(result.spoken_feedback).toBe("That's right.");
  });

  it("starts another backend session after a completed practice",async()=>{
    const session=new FakeSession();
    const tools=new StudioBrainCoachToolController("pilot-program",session as never);
    await start(tools);
    await tools.invoke("submit_brain_coach_answer",{step_index:0,answer:"869"});
    await tools.invoke("submit_brain_coach_answer",{step_index:1,answer:"Elsie"});

    const restarted=await start(tools);

    expect(session.starts).toEqual(["pilot-program","pilot-program"]);
    expect(restarted).toMatchObject({ok:true,state:"in_progress",done:false,step:first});
  });

  it("ends a completed conversation without abandoning the recorded practice",async()=>{
    const session=new FakeSession();
    const tools=new StudioBrainCoachToolController("pilot-program",session as never);
    await start(tools);
    await tools.invoke("submit_brain_coach_answer",{step_index:0,answer:"869"});
    await tools.invoke("submit_brain_coach_answer",{step_index:1,answer:"Elsie"});

    const ended=await tools.invoke("end_conversation",{});

    expect(ended).toMatchObject({ok:true,state:"completed",done:true,ended:true});
    expect(session.abandoned).toBe(0);
  });

  it("reports failed transcription and requires confirmation before abandoning",async()=>{
    const session=new FakeSession();
    const tools=new StudioBrainCoachToolController("pilot-program",session as never);
    await start(tools);
    const failure=await tools.invoke("report_brain_coach_transcription_failed",{});
    expect(session.stages).toEqual(["transcription_failed"]);
    expect(failure.guidance).toContain("Never guess");
    expect(failure.guidance).not.toContain("Did you say");
    expect(await tools.invoke("abandon_brain_coach_session",{reason:"stop",confirmed:true})).toMatchObject({ok:false,state:"in_progress"});
    expect(await tools.invoke("abandon_brain_coach_session",{reason:"stop",confirmed:false})).toMatchObject({confirmation_required:true,state:"in_progress"});
    expect(await tools.invoke("abandon_brain_coach_session",{reason:"stop",confirmed:true})).toMatchObject({abandoned:true,state:"abandoned"});
    expect(session.abandoned).toBe(1);
  });

  it("starts a fresh practice after abandoning an accidentally advanced session",async()=>{
    const session=new FakeSession();
    const tools=new StudioBrainCoachToolController("pilot-program",session as never);
    await start(tools);
    expect(await tools.invoke("abandon_brain_coach_session",{reason:"restart",confirmed:false})).toMatchObject({confirmation_required:true,state:"in_progress"});
    expect(await tools.invoke("abandon_brain_coach_session",{reason:"restart",confirmed:true})).toMatchObject({abandoned:true,state:"abandoned",restart_requested:true});

    const restarted=await tools.invoke("start_brain_coach_session",{program_key:"pilot-program",confirmed_opt_in:true});

    expect(session.abandoned).toBe(1);
    expect(session.starts).toEqual(["pilot-program","pilot-program"]);
    expect(restarted).toMatchObject({ok:true,state:"in_progress",abandoned:false,step:first});
  });

  it("never fabricates a live result",async()=>{
    const session=new FakeSession();
    const tools=new StudioBrainCoachToolController("pilot-program",session as never);
    const result=await tools.invoke("get_my_result",{});
    expect(result).toMatchObject({ok:true,state:"not_started"});
    expect(JSON.stringify(result)).not.toMatch(/"score"|"points"|"accuracy"/i);
  });

  it("uses an explicit neutral phrase when the server cannot score an answer",async()=>{
    const session=new FakeSession();
    session.submit=async()=>({done:false,step:second,feedback:"unavailable" as const});
    const tools=new StudioBrainCoachToolController("pilot-program",session as never);
    await start(tools);
    const result=await tools.invoke("submit_brain_coach_answer",{step_index:0,answer:"869"});
    expect(result.spoken_feedback).toBe("I couldn't score that one reliably.");
  });
});
