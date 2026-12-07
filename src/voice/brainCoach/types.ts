export type BrainCoachAnswerKind = "digits" | "count" | "short_answer" | "questions";

export type BrainCoachConnectionState = "disconnected" | "reconnected";

export interface VoiceProvider {
  connect(opts: { language: string; instructions: string }): Promise<void>;
  say(text: string): Promise<void>;
  listen(opts: { kind: BrainCoachAnswerKind; timeoutMs: number }): Promise<string | null>;
  onConnection(cb: (state: BrainCoachConnectionState) => void): void;
  close(): Promise<void>;
}

export class VoiceProviderNotConfigured extends Error {
  constructor() {
    super("Brain Coach voice is not configured for this environment.");
    this.name = "VoiceProviderNotConfigured";
  }
}
