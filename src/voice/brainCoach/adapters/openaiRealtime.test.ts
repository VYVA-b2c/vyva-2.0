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
  const remoteAudio = { autoplay: false, srcObject: null as MediaStream | null };
  vi.stubGlobal("Audio", class { autoplay = false; srcObject: MediaStream | null = null;
    constructor() { return remoteAudio; } });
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
    expect(tracks.map(track => track.enabled)).toEqual([false, false]);
    const create = channel.send.mock.calls.map(([raw]) => JSON.parse(raw))
      .find(message => message.type === "response.create");
    expect(create.response).toMatchObject({
      conversation: "none", input: [], output_modalities: ["audio"], tools: [], tool_choice: "none",
      metadata: { brain_coach_speech_id: expect.any(String) },
      instructions: expect.stringContaining(JSON.stringify("Test prompt")),
    });
    const speechId = create.response.metadata.brain_coach_speech_id;
    event("response.created", { response: { id: "response-1", status: "in_progress",
      metadata: { brain_coach_speech_id: speechId } } });
    event("response.output_audio_transcript.delta", { response_id: "response-1", delta: "Test " });
    event("response.output_audio_transcript.delta", { response_id: "response-1", delta: "prompt" });
    event("response.output_audio_transcript.done", { response_id: "response-1", transcript: "Test prompt." });
    event("response.done", { response: { id: "response-1", status: "completed" } });
    expect(finishedSpeaking).toBe(false);
    event("output_audio_buffer.stopped");
    await prompt;
    expect(finishedSpeaking).toBe(true);
    expect(remoteAudio.autoplay).toBe(true);

    const changed = provider.say("What has keys but no locks?");
    await Promise.resolve();
    const secondCreate = channel.send.mock.calls.map(([raw]) => JSON.parse(raw))
      .filter(message => message.type === "response.create").at(-1);
    const secondSpeechId = secondCreate.response.metadata.brain_coach_speech_id;
    event("response.created", { response: { id: "response-2", status: "in_progress",
      metadata: { brain_coach_speech_id: secondSpeechId } } });
    event("response.output_audio_transcript.delta", { response_id: "response-2", delta: "The answer is a piano" });
    await expect(changed).rejects.toThrow("brain_coach_voice_prompt_changed");
    expect(channel.send.mock.calls.map(([raw]) => JSON.parse(raw))).toEqual(expect.arrayContaining([
      { type: "response.cancel", response_id: "response-2" },
      { type: "output_audio_buffer.clear" },
    ]));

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
  expect(remoteAudio.srcObject).toBeNull();
});
