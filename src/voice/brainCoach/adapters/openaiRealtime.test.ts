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
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: async () => stream } });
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
    } else if (update.type === "response.create") {
      expect(update.response).toMatchObject({
        conversation: "none",
        input: [],
        output_modalities: ["audio"],
        instructions: expect.stringMatching(/^Prononcez uniquement/),
      });
      expect(update.response.instructions).toContain(JSON.stringify("Test prompt"));
    }
  });
  const exchangeOffer = vi.fn().mockResolvedValue("test-answer");
  const provider = new OpenAIRealtimeBrainCoachVoiceProvider(exchangeOffer);
  await provider.connect({ language: "fr-FR", instructions: "Garde vocale stricte" });
  expect(exchangeOffer).toHaveBeenCalledWith("test-offer", expect.any(AbortSignal));
  try {
    let finishedSpeaking = false;
    const prompt = provider.say("Test prompt").then(() => { finishedSpeaking = true; });
    event("response.done", { response: { status: "completed" } });
    await Promise.resolve();
    expect(finishedSpeaking).toBe(false);
    expect(tracks.map(track => track.enabled)).toEqual([false, false]);
    event("output_audio_buffer.stopped");
    await prompt;

    const opts = { kind: "short_answer" as const, timeoutMs: 200 };
    provider.setMuted(false);
    expect(tracks.map(track => track.enabled)).toEqual([true, true]);
    const first = provider.listen(opts);
    event("input_audio_buffer.speech_started", { item_id: "cancelled" });
    provider.setMuted(true);
    await expect(first).resolves.toBeNull();

    const retry = provider.listen(opts);
    provider.setMuted(true); // A second click must leave the muted retry available.
    provider.setMuted(false);
    event("conversation.item.input_audio_transcription.completed", { item_id: "cancelled", transcript: "old" });
    event("input_audio_buffer.speech_started", { item_id: "current" });
    event("conversation.item.input_audio_transcription.completed", { item_id: "current", transcript: "new" });
    await expect(retry).resolves.toBe("new");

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
});
