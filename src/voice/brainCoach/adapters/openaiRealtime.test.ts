import { afterEach, expect, it, vi } from "vitest";
import { OpenAIRealtimeBrainCoachVoiceProvider } from "./openaiRealtime";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("gates the outgoing tracks and discards late transcripts across mute, timeout and retry", async () => {
  vi.useFakeTimers();
  const tracks = Array.from({ length: 2 }, () => ({ enabled: true, stop: vi.fn() }));
  const stream = { getAudioTracks: () => tracks, getTracks: () => tracks };
  const getUserMedia = vi.fn(async () => stream);
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  class Utterance {
    lang = "";
    voice: SpeechSynthesisVoice | null = null;
    onend: (() => void) | null = null;
    onerror: (() => void) | null = null;
    constructor(readonly text: string) {}
  }
  const utterances: Utterance[] = [];
  const synthesis = {
    getVoices: vi.fn(() => [{ lang: "fr-FR", name: "French", voiceURI: "fr", localService: true, default: false }]),
    speak: vi.fn((utterance: Utterance) => { utterances.push(utterance); }),
    cancel: vi.fn(),
  };
  vi.stubGlobal("SpeechSynthesisUtterance", Utterance);
  Object.defineProperty(window, "speechSynthesis", { configurable: true, value: synthesis });
  const channel = Object.assign(new EventTarget(), {
    readyState: "open", send: vi.fn(), close: vi.fn(),
  });
  const event = (type: string, fields: Record<string, unknown> = {}) => {
    channel.dispatchEvent(new MessageEvent("message", { data: JSON.stringify({ type, ...fields }) }));
  };
  vi.stubGlobal("RTCPeerConnection", class extends EventTarget {
    createDataChannel() { return channel; }
    addTrack(track: { enabled: boolean }) { expect(track.enabled).toBe(false); }
    async createOffer() { return { sdp: "test-offer" }; }
    async setLocalDescription() {}
    async setRemoteDescription() { channel.dispatchEvent(new Event("open")); }
    close() {}
  });
  vi.stubGlobal("fetch", async () => new Response("test-answer"));

  channel.send.mockImplementation((raw: string) => {
    const update = JSON.parse(raw);
    if (update.type === "session.update") {
      expect(update.session.audio.input.turn_detection.create_response).toBe(false);
      expect(update.session.audio.input.turn_detection).toMatchObject({
        type: "server_vad",
        threshold: 0.35,
        prefix_padding_ms: 500,
        silence_duration_ms: 700,
        create_response: false,
        interrupt_response: false,
      });
      expect(update.session.instructions).toBe("Garde vocale stricte");
      expect(update.session.audio.input.transcription).toMatchObject({
        model: "gpt-4o-mini-transcribe",
        language: "fr",
        prompt: expect.stringContaining("spoken counts as Arabic numerals"),
      });
      expect(update.session.tools).toEqual([]);
      // Studio can report its initial configuration before echoing our update.
      event("session.updated", { session: { tools: [{ type: "function" }], tool_choice: "auto",
        audio: { input: { turn_detection: { create_response: true, interrupt_response: true } } } } });
      expect(tracks.every(track => !track.enabled)).toBe(true);
      queueMicrotask(() => event("session.updated", { session: update.session }));
    } else if (update.type === "input_audio_buffer.clear") {
      expect(tracks.every(track => !track.enabled)).toBe(true);
    }
  });
  const exchangeOffer = vi.fn().mockResolvedValue("test-answer");
  const provider = new OpenAIRealtimeBrainCoachVoiceProvider(exchangeOffer);
  await provider.connect({ language: "fr-FR", instructions: "Garde vocale stricte" });
  expect(exchangeOffer).toHaveBeenCalledWith("test-offer", expect.any(AbortSignal));
  expect(getUserMedia).toHaveBeenCalledWith({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  try {
    let finishedSpeaking = false;
    const prompt = provider.say("Test prompt").then(() => { finishedSpeaking = true; });
    await Promise.resolve();
    expect(finishedSpeaking).toBe(false);
    expect(utterances).toHaveLength(1);
    expect(utterances[0]).toMatchObject({ text: "Test prompt", lang: "fr-FR" });
    expect(tracks.map(track => track.enabled)).toEqual([false, false]);
    expect(channel.send.mock.calls.map(([raw]) => JSON.parse(raw).type)).not.toContain("response.create");
    utterances[0]!.onend?.();
    await prompt;

    const opts = { kind: "short_answer" as const, timeoutMs: 200 };
    const first = provider.listen(opts);
    provider.setMuted(false);
    expect(tracks.map(track => track.enabled)).toEqual([true, true]);
    event("input_audio_buffer.speech_started", { item_id: "cancelled" });
    provider.setMuted(true);
    await expect(first).resolves.toBeNull();

    const retry = provider.listen(opts);
    provider.setMuted(true); // A second click must leave the muted retry available.
    provider.setMuted(false);
    event("conversation.item.input_audio_transcription.completed", { item_id: "cancelled", transcript: "old" });
    event("conversation.item.input_audio_transcription.failed", { item_id: "cancelled" });
    event("input_audio_buffer.speech_started", { item_id: "current" });
    event("conversation.item.input_audio_transcription.completed", { item_id: "current", transcript: "new" });
    await expect(retry).resolves.toBe("new");

    provider.setMuted(true);
    const timedOut = provider.listen(opts);
    await vi.advanceTimersByTimeAsync(opts.timeoutMs);
    await expect(timedOut).resolves.toBeNull();
    provider.setMuted(true);
    expect(tracks.map(track => track.enabled)).toEqual([false, false]);
    for (const track of tracks) expect(track.stop).not.toHaveBeenCalled();
  } finally {
    await provider.close();
  }
  for (const track of tracks) expect(track.stop).toHaveBeenCalledOnce();
  expect(synthesis.cancel).toHaveBeenCalled();
});
