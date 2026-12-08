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
  spoken_feedback?: string;
  confirmation_required?: boolean;
  confirmation_prompt?: string;
  restart_requested?: boolean;
};

const object = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

const onlyKeys = (value: Record<string, unknown>, allowed: readonly string[]) =>
  Object.keys(value).every((key) => allowed.includes(key));

const spokenFeedback = (feedback: VoiceAnswerFeedback) => {
  if (feedback === "correct") return "That's right.";
  if (feedback === "partly_correct") return "You got part of that.";
  if (feedback === "incorrect") return "Not quite, but good try.";
  return "I couldn't score that one reliably.";
};

/** Executes Studio client tools against the authenticated website session.
 * The Studio model never supplies a profile id and never receives scores. */
export class StudioBrainCoachToolController {
  private step: BrainCoachVoiceStep | null = null;
  private state: ToolResult["state"] = "not_started";
  private pendingAbandonReason: "stop" | "restart" | null = null;
  private participantTurnObserved = false;
  private explicitOptInObserved = false;
  private restartAuthorized = false;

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
      if (!onlyKeys(args, ["program_key", "confirmed_opt_in"])
        || args.program_key !== this.programKey
        || args.confirmed_opt_in !== true) {
        return { ok:false, error:"Use the authorised programme key and explicit opt-in flag." };
      }
      if ((this.state === "not_started" || this.state === "completed")
        && !this.participantTurnObserved
        && !this.explicitOptInObserved) {
        return {
          ...this.current(),
          ok:false,
          confirmation_required:true,
          confirmation_prompt:"Welcome to VIVA Brain Coach. Would you like to start?",
          error:"Wait for the participant to opt in before starting the practice.",
        };
      }
      if (this.state === "abandoned" && !this.restartAuthorized) {
        return { ...this.current(), ok:false, error:"A fresh practice was not confirmed." };
      }
      const result = await this.session.start(this.programKey);
      this.pendingAbandonReason = null;
      this.participantTurnObserved = false;
      this.explicitOptInObserved = false;
      this.restartAuthorized = false;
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
      this.pendingAbandonReason = null;
      this.step = result.step;
      this.state = result.done ? "completed" : "in_progress";
      return {
        ...this.current(),
        feedback:result.feedback,
        spoken_feedback:spokenFeedback(result.feedback),
        guidance:"Say spoken_feedback exactly once before reading the next returned question. Do not add submission narration or repeat the participant's answer.",
      };
    }

    if (name === "report_brain_coach_transcription_failed") {
      if (!onlyKeys(args, [])) return { ok:false, error:"This action accepts no arguments." };
      await this.session.stage("transcription_failed");
      return { ...this.current(), guidance:"Say only: Sorry, I didn't catch that. Please say it again. Never guess, quote or suggest an answer. Do not skip or advance." };
    }

    if (name === "abandon_brain_coach_session") {
      if (this.state !== "in_progress" || !this.step) {
        return { ok:false, error:"There is no active Brain Coach practice to stop or restart." };
      }
      if (!onlyKeys(args, ["reason", "confirmed"])
        || !["stop", "restart"].includes(String(args.reason))
        || typeof args.confirmed !== "boolean") {
        return { ok:false, error:"Give reason stop or restart and whether the member confirmed it." };
      }
      const reason = args.reason as "stop" | "restart";
      if (args.confirmed === false) {
        this.pendingAbandonReason = reason;
        return {
          ...this.current(),
          confirmation_required:true,
          confirmation_prompt:reason === "restart"
            ? "Would you like me to stop this practice and restart it from the beginning?"
            : "Would you like me to stop this practice?",
        };
      }
      if (this.pendingAbandonReason !== reason) {
        return {
          ...this.current(),
          ok:false,
          error:"Ask the member to confirm before stopping or restarting the active practice.",
        };
      }
      await this.session.abandon();
      this.pendingAbandonReason = null;
      this.restartAuthorized = reason === "restart";
      this.step = null;
      this.state = "abandoned";
      return { ...this.current(), restart_requested:reason === "restart" };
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

  noteParticipantTurn(transcript?: string) {
    // The ordered user conversation item arrives before the model can call a
    // tool. Transcription completes independently and can arrive afterwards,
    // so it cannot be the sole runtime consent gate.
    if (transcript === undefined) {
      this.participantTurnObserved = true;
      return;
    }
    const normalized = transcript.toLowerCase().replace(/[^a-z0-9' ]+/g," ").replace(/\s+/g," ").trim();
    if (/^(yes|yes please|start|start please|let's start|lets start|ready|i am ready|i'm ready|okay|ok|go ahead|begin)$/.test(normalized)) {
      this.explicitOptInObserved = true;
    }
  }

  async stop(keepalive = false) {
    await this.session.abandon(keepalive);
    if (this.state !== "completed") this.state = "abandoned";
    this.step = null;
    this.pendingAbandonReason = null;
    this.participantTurnObserved = false;
    this.explicitOptInObserved = false;
    this.restartAuthorized = false;
  }
}
