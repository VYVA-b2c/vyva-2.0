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

export function rawAnswerFromTranscript(kind: Exclude<BrainCoachAnswerKind, "questions">, transcript: string): string | number | null {
  const value = transcript.trim();
  if (!value) return null;
  if (kind === "digits") {
    const digits = value.replace(/\D/g, "");
    return digits.length > 0 && digits.length <= 40 ? digits : null;
  }
  if (kind === "count") {
    if (!/^\d+$/.test(value)) return null;
    const count = Number(value);
    return Number.isSafeInteger(count) && count <= 1_000_000 ? count : null;
  }
  // eslint-disable-next-line no-control-regex -- deliberately rejects control characters in member speech
  if (value.length > 80 || value.split(/\s+/).length > 12 || /[\r\n\u0000-\u001f]/.test(value)) return null;
  return value;
}

export class BrainCoachVoiceRunner {
  private stopped = false;
  private running = false;

  constructor(
    private readonly provider: VoiceProvider,
    private readonly session = new BrainCoachVoiceSession(),
    private readonly timeoutMs = 20_000,
    private readonly onConnected: () => void = () => {},
  ) {}

  private async hear(kind: BrainCoachAnswerKind, retryLine?: string): Promise<string | null> {
    const first = await this.provider.listen({ kind, timeoutMs: this.timeoutMs });
    if (first?.trim()) return first;
    if (retryLine) await this.provider.say(retryLine);
    return this.provider.listen({ kind, timeoutMs: this.timeoutMs });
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
        if (raw === null) await this.session.stage("transcription_failed");
        answers[question.id] = raw;
      }
      return { answers };
    }
    const transcript = await this.hear(payload.answer_kind, retryLine);
    const answer = transcript ? rawAnswerFromTranscript(payload.answer_kind, transcript) : null;
    if (answer === null) await this.session.stage("transcription_failed");
    return { answer };
  }

  async run(programKey: string): Promise<void> {
    if (this.running) throw new Error("brain_coach_voice_already_running");
    this.running = true;
    let activeStep: BrainCoachVoiceStep | null = null;
    try {
      const started = await this.session.start(programKey);
      activeStep = started.step;
      if (!activeStep || started.done) return;

      this.provider.onConnection((state) => { void this.session.stage(state).catch(() => {}); });
      await this.provider.connect({
        language: activeStep.content.language,
        instructions: PROVIDER_INSTRUCTIONS,
      });
      this.onConnected();

      const firstLines = lines(activeStep);
      if (firstLines.greeting) await this.provider.say(firstLines.greeting);
      while (activeStep && !this.stopped) {
        await this.provider.say(activeStep.content.payload.prompt);
        const raw = await this.answer(activeStep);
        if (this.stopped) break;
        const result = await this.session.submit(activeStep.step_index, raw);
        const previousLines = lines(activeStep);
        activeStep = result.step;
        if (activeStep && previousLines.transition) await this.provider.say(previousLines.transition);
        if (!activeStep && previousLines.closing) await this.provider.say(previousLines.closing);
      }
    } catch (error) {
      if (!this.stopped) await this.session.abandon().catch(() => {});
      throw error;
    } finally {
      await this.provider.close().catch(() => {});
      this.running = false;
    }
  }

  async stop(keepalive = false): Promise<void> {
    this.stopped = true;
    await Promise.allSettled([this.session.abandon(keepalive), this.provider.close()]);
  }
}
