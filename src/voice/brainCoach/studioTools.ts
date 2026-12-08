import {
  BrainCoachVoiceSession,
  type BrainCoachVoiceStep,
  type VoiceAnswerFeedback,
  type VoicePracticeEvent,
} from "@/lib/brainCoachVoiceSession";

type SessionBridge = Pick<BrainCoachVoiceSession, "start" | "submit" | "stage" | "abandon">;

type ToolResult = {
  ok: boolean;
  state?: "not_started" | "in_progress" | "completed" | "abandoned";
  done?: boolean;
  abandoned?: boolean;
  ended?: boolean;
  program_key?: string;
  step?: BrainCoachVoiceStep | null;
  error?: string;
  guidance?: string;
  feedback?: VoiceAnswerFeedback;
};

const object = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

const onlyKeys = (value: Record<string, unknown>, allowed: readonly string[]) =>
  Object.keys(value).every((key) => allowed.includes(key));

/** Executes Studio client tools against the authenticated website session.
 * The Studio model never supplies a profile id and never receives scores. */
export class StudioBrainCoachToolController {
  private step: BrainCoachVoiceStep | null = null;
  private state: ToolResult["state"] = "not_started";

  constructor(
    readonly programKey: string,
    private readonly session: SessionBridge = new BrainCoachVoiceSession(),
  ) {}

  private current(): ToolResult {
    return {
      ok: true,
      program_key: this.programKey,
      state: this.state,
      step: this.step,
      done: this.state === "completed",
      abandoned: this.state === "abandoned",
    };
  }

  async invoke(name: string, value: unknown): Promise<ToolResult> {
    const args = object(value) ? value : {};
    if (name === "start_brain_coach_session") {
      if (!onlyKeys(args, ["program_key"]) || args.program_key !== this.programKey) {
        return { ok:false, error:"Use the authorised programme key returned by VYVA." };
      }
      const result = await this.session.start(this.programKey);
      this.step = result.step;
      this.state = result.done ? "completed" : "in_progress";
      return this.current();
    }

    if (name === "submit_brain_coach_answer") {
      if (this.state !== "in_progress" || !this.step) return { ok:false, error:"Start the authorised Brain Coach session first." };
      if (!onlyKeys(args, ["step_index", "answer", "answers"]) || !Number.isInteger(args.step_index)) {
        return { ok:false, error:"Submit the current step index and one raw answer shape only." };
      }
      const hasAnswer = Object.prototype.hasOwnProperty.call(args, "answer");
      const hasAnswers = Object.prototype.hasOwnProperty.call(args, "answers");
      if (hasAnswer === hasAnswers) return { ok:false, error:"Send either answer or answers, never both." };
      let params: { answer:unknown } | { answers:unknown };
      if (hasAnswer && this.step.content.payload.answer_kind === "questions") {
        const questions = this.step.content.payload.questions;
        if (questions.length !== 1) {
          return { ok:false, error:"Send answers keyed by every returned story question id." };
        }
        params = { answers:{ [questions[0]!.id]:args.answer } };
      } else {
        params = hasAnswer ? { answer:args.answer } : { answers:args.answers };
      }
      const result = await this.session.submit(args.step_index as number, params);
      this.step = result.step;
      this.state = result.done ? "completed" : "in_progress";
      return { ...this.current(), feedback:result.feedback };
    }

    if (name === "report_brain_coach_transcription_failed") {
      if (!onlyKeys(args, [])) return { ok:false, error:"This action accepts no arguments." };
      await this.session.stage("transcription_failed");
      return { ...this.current(), guidance:"Ask the participant to repeat the same answer; do not skip or advance." };
    }

    if (name === "abandon_brain_coach_session") {
      await this.session.abandon();
      this.step = null;
      this.state = "abandoned";
      return this.current();
    }

    // Ending the voice conversation after a completed practice is not an
    // abandonment. Keep the completed session intact and let the transport
    // close only after Studio has delivered its goodbye.
    if (name === "end_conversation") {
      if (!onlyKeys(args, [])) return { ok:false, error:"This action accepts no arguments." };
      if (this.state === "in_progress") {
        return { ok:false, error:"Finish or abandon the active Brain Coach session before ending the conversation." };
      }
      return { ...this.current(), ended:true };
    }

    if (name === "get_my_programme") return this.current();
    if (name === "get_my_result") {
      return {
        ok:true,
        program_key:this.programKey,
        state:this.state,
        done:this.state === "completed",
        guidance:"No score is available through the live voice tool. Do not invent performance feedback.",
      };
    }
    return { ok:false, error:"Tool not allowed for this Brain Coach session." };
  }

  stage(type: Extract<VoicePracticeEvent, "disconnected" | "reconnected">) {
    return this.session.stage(type);
  }

  async stop(keepalive = false) {
    await this.session.abandon(keepalive);
    if (this.state !== "completed") this.state = "abandoned";
    this.step = null;
  }
}
