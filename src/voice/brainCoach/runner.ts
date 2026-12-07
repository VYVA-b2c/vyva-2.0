import {
  BrainCoachVoiceSession,
  type BrainCoachVoiceStep,
} from "@/lib/brainCoachVoiceSession";
import type { BrainCoachAnswerKind, VoiceProvider } from "./types";

const PROVIDER_INSTRUCTIONS = "Read only the exact text supplied by VYVA. Do not add, judge, score, praise, correct, or choose questions.";

type VoiceLines = {
  greeting?: string;
  retry?: string;
  transition?: string;
  closing?: string;
};

function lines(step: BrainCoachVoiceStep): VoiceLines {
  return step.content.payload.voice_lines ?? {};
}

const digitNames = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];

export function rawAnswerFromTranscript(kind: Exclude<BrainCoachAnswerKind, "questions">, transcript: string): string | number | null {
  const value = transcript.trim();
  if (!value) return null;
  if (kind === "digits" || kind === "count") {
    const normal = value.toLowerCase().replace(/[.!?]+$/, "").trim();
    const tokens = kind === "count" ? [normal] : normal.split(/[\s,–—-]+/).filter(Boolean);
    if (!tokens.length) return null;
    let digits = "";
    for (const token of tokens) {
      if (/^\d+$/.test(token)) digits += token;
      else {
        const digit = digitNames.indexOf(token);
        if (digit < 0) return null;
        digits += String(digit);
      }
    }
    if (kind === "digits") return digits.length <= 40 ? digits : null;
    const count = Number(digits);
    return Number.isSafeInteger(count) && count <= 1_000_000 ? count : null;
  }
  // eslint-disable-next-line no-control-regex -- deliberately rejects control characters in member speech
  if (value.length > 80 || value.split(/\s+/).length > 12 || /[\r\n\u0000-\u001f]/.test(value)) return null;
  return value;
}

export class BrainCoachVoiceRunner {
  private stopped = false;
  private running = false;
  private connected = false;
  private listening = false;
  private manuallyMuted = false;

  constructor(
    private readonly provider: VoiceProvider,
    private readonly session = new BrainCoachVoiceSession(),
    private readonly timeoutMs = 20_000,
    private readonly onConnected: () => void = () => {},
    private readonly onMicMuted: (muted: boolean) => void = () => {},
  ) {}

  private updateMicrophone(): void {
    const muted = this.manuallyMuted || !this.listening;
    this.provider.setMuted(muted);
    this.onMicMuted(muted);
  }

  setMuted(muted: boolean): boolean {
    if (!this.connected) return false;
    this.manuallyMuted = muted;
    this.updateMicrophone();
    return true;
  }

  private async listen(kind: BrainCoachAnswerKind): Promise<string | null> {
    if (!this.connected) return null;
    this.listening = true;
    try {
      this.updateMicrophone();
      return await this.provider.listen({ kind, timeoutMs: this.timeoutMs });
    } finally {
      this.listening = false;
      if (this.connected) this.updateMicrophone();
    }
  }

  private async hear(kind: BrainCoachAnswerKind, retryLine?: string): Promise<string | null> {
    const first = await this.listen(kind);
    if (this.stopped || first?.trim()) return first;
    if (retryLine) await this.provider.say(retryLine);
    return this.listen(kind);
  }

  private async answer(step: BrainCoachVoiceStep): Promise<Record<string, unknown>> {
    const payload = step.content.payload;
    const retryLine = lines(step).retry;
    if (payload.answer_kind === "questions") {
      const answers: Record<string, string | number | null> = {};
      for (const question of payload.questions) {
        if (this.stopped) return { answers };
        await this.provider.say(question.question);
        const transcript = await this.hear("short_answer", retryLine);
        const raw = transcript ? rawAnswerFromTranscript("short_answer", transcript) : null;
        if (!this.stopped && raw === null) await this.session.stage("transcription_failed");
        answers[question.id] = raw;
      }
      return { answers };
    }
    const transcript = await this.hear(payload.answer_kind, retryLine);
    const answer = transcript ? rawAnswerFromTranscript(payload.answer_kind, transcript) : null;
    if (!this.stopped && answer === null) await this.session.stage("transcription_failed");
    return { answer };
  }

  async run(programKey: string): Promise<void> {
    if (this.running) throw new Error("brain_coach_voice_already_running");
    this.running = true;
    let activeStep: BrainCoachVoiceStep | null = null;
    try {
      const started = await this.session.start(programKey);
      activeStep = started.step;
      if (this.stopped || !activeStep || started.done) return;

      this.provider.onConnection((state) => { void this.session.stage(state).catch(() => {}); });
      await this.provider.connect({
        language: activeStep.content.language,
        instructions: PROVIDER_INSTRUCTIONS,
      });
      if (this.stopped) return;
      this.connected = true;
      this.updateMicrophone();
      this.onConnected();

      const firstLines = lines(activeStep);
      if (firstLines.greeting) await this.provider.say(firstLines.greeting);
      while (activeStep && !this.stopped) {
        await this.provider.say(activeStep.content.payload.prompt);
        const raw = await this.answer(activeStep);
        if (this.stopped) break;
        const result = await this.session.submit(activeStep.step_index, raw);
        if (this.stopped) break;
        const previousLines = lines(activeStep);
        activeStep = result.step;
        if (activeStep && previousLines.transition) await this.provider.say(previousLines.transition);
        if (!activeStep && previousLines.closing) await this.provider.say(previousLines.closing);
      }
    } catch (error) {
      if (!this.stopped) await this.session.abandon().catch(() => {});
      throw error;
    } finally {
      this.connected = false;
      await this.provider.close().catch(() => {});
      this.running = false;
    }
  }

  async stop(keepalive = false): Promise<void> {
    this.stopped = true;
    if (this.connected) {
      this.listening = false;
      this.updateMicrophone();
      this.connected = false;
    }
    await Promise.allSettled([this.session.abandon(keepalive), this.provider.close()]);
  }
}
