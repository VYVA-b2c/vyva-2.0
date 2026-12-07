import { VoiceProviderNotConfigured, type VoiceProvider } from "../types";

export class StubBrainCoachVoiceProvider implements VoiceProvider {
  setMuted(): void {}
  onConnection(): void {}
  async connect(): Promise<void> { throw new VoiceProviderNotConfigured(); }
  async say(): Promise<void> { throw new VoiceProviderNotConfigured(); }
  async listen(): Promise<string | null> { throw new VoiceProviderNotConfigured(); }
  async close(): Promise<void> {}
}
