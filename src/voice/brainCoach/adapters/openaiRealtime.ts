import { StubBrainCoachVoiceProvider } from "./stub";
import { apiFetch } from "@/lib/queryClient";
import type { BrainCoachAnswerKind, BrainCoachConnectionState, VoiceProvider } from "../types";

type RealtimeEvent = {
  type?: string;
  transcript?: string;
  item_id?: string;
  error?: { message?: string };
};

export async function loadBrainCoachVoiceLaunch(profileId?: string): Promise<{
  programKey: string; provider: VoiceProvider; practiceProfileId?: string;
}> {
  const request = await apiFetch("/api/brain-coach/voice-token", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ profileId }),
  });
  if (!request.ok) throw new Error("brain_coach_voice_unavailable");
  const launch = await request.json();
  if (!launch.program_key) throw new Error("brain_coach_voice_program_missing");
  if (launch.provider === "studio") {
    const member = launch.profile_id;
    if (typeof member !== "string" || !member || (profileId && member !== profileId)) throw new Error("brain_coach_profile_changed");
    const provider = new OpenAIRealtimeBrainCoachVoiceProvider(async (sdp, signal) => {
      const response = await apiFetch("/api/brain-coach/practice/offer", { method: "POST",
        headers: { "content-type": "application/json" }, body: JSON.stringify({ profileId: member, sdp }), signal });
      if (!response.ok) throw new Error("brain_coach_studio_unavailable");
      const reply = await response.json();
      if (typeof reply.sdp !== "string" || !reply.sdp.startsWith("v=0")) throw new Error("brain_coach_voice_bad_answer");
      return reply.sdp;
    });
    return { programKey: launch.program_key, practiceProfileId: member, provider };
  }
  if (profileId) throw new Error("brain_coach_studio_unavailable");
  if (launch.provider === "stub") return { programKey: launch.program_key, provider: new StubBrainCoachVoiceProvider() };
  if (launch.provider !== "openai" || !launch.value) throw new Error("brain_coach_voice_token_missing");
  return { programKey: launch.program_key, provider: new OpenAIRealtimeBrainCoachVoiceProvider(launch.value) };
}

export class OpenAIRealtimeBrainCoachVoiceProvider implements VoiceProvider {
  private peer: RTCPeerConnection | null = null;
  private channel: RTCDataChannel | null = null;
  private microphone: MediaStream | null = null;
  private connectionCallback: (state: BrainCoachConnectionState) => void = () => {};
  private transcriptWaiter: { resolve:(value:string|null)=>void; timer:number; items:Set<string> } | null = null;
  private speechWaiter: { resolve:()=>void; reject:(error:Error)=>void; timer:number } | null = null;
  private connectedOnce = false;
  private language = "en-US";

  private readonly lifetime = new AbortController();
  constructor(private readonly transport: string | ((sdp: string, signal: AbortSignal) => Promise<string>)) {}

  private async exchangeOffer(sdp: string, signal: AbortSignal): Promise<string> {
    if (typeof this.transport !== "string") return this.transport(sdp, signal);
    const response = await fetch("https://api.openai.com/v1/realtime/calls", {
      method: "POST", headers: { authorization: `Bearer ${this.transport}`, "content-type": "application/sdp" },
      body: sdp, signal,
    });
    if (!response.ok) throw new Error("brain_coach_voice_connect_failed");
    return response.text();
  }

  private async prepareChannel(channel: RTCDataChannel, language: string, instructions: string): Promise<void> {
    // All tracks remain muted until Studio acknowledges runner-controlled turns.
    const signal = this.lifetime.signal;
    if (signal.aborted) throw new Error("brain_coach_voice_closed");
    await new Promise<void>((resolve, reject) => {
      const finish = (error?: Error) => {
        window.clearTimeout(timer);
        channel.removeEventListener("open", configure);
        channel.removeEventListener("message", updated);
        channel.removeEventListener("close", closed);
        channel.removeEventListener("error", closed);
        signal.removeEventListener("abort", closed);
        if (error) reject(error); else resolve();
      };
      const closed = () => finish(new Error("brain_coach_voice_disconnected"));
      const updated = (message: MessageEvent<string>) => {
        let event;
        try { event = JSON.parse(message.data); } catch { return; }
        if (event.type === "error") return finish(new Error("brain_coach_voice_configuration_failed"));
        if (event.type !== "session.updated") return;
        const vad = event.session?.audio?.input?.turn_detection;
        // Studio may publish its defaults before acknowledging this channel's update.
        // Leave the mic gated until practice settings arrive or negotiation times out.
        if (vad?.create_response !== false || vad?.interrupt_response !== false ||
            vad?.threshold !== 0.35 || vad?.prefix_padding_ms !== 500 || vad?.silence_duration_ms !== 700 ||
            !Array.isArray(event.session?.tools) || event.session.tools.length !== 0 ||
            event.session.tool_choice !== "none" || event.session.instructions !== instructions) return;
        finish();
      };
      const configure = () => {
        // Direct sessions are already configured by the existing token endpoint.
        if (typeof this.transport === "string") return finish();
        try {
          this.send({ type: "session.update", session: { type: "realtime", tools: [], tool_choice: "none", instructions,
            audio: { input: { transcription: { model: "gpt-4o-mini-transcribe", language: language.split("-")[0],
              prompt: "Transcribe spoken counts as Arabic numerals. For digit sequences, preserve each spoken digit separately and in order. Transcribe all other speech normally." },
              // Short digit and count replies are easy to miss at the default
              // activation threshold. Keep enough pre-roll for soft speech and
              // a deliberate silence window without enabling model responses.
              turn_detection: { type: "server_vad", threshold: 0.35, prefix_padding_ms: 500,
                silence_duration_ms: 700, create_response: false, interrupt_response: false } } } } });
        } catch { closed(); }
      };
      const timer = window.setTimeout(() => finish(new Error("brain_coach_voice_connect_timeout")), 30_000);
      channel.addEventListener("message", updated);
      channel.addEventListener("close", closed);
      channel.addEventListener("error", closed);
      signal.addEventListener("abort", closed);
      if (channel.readyState === "open") configure();
      else channel.addEventListener("open", configure, { once: true });
    });
  }

  onConnection(cb: (state: BrainCoachConnectionState) => void): void { this.connectionCallback = cb; }

  setMuted(muted: boolean): void {
    const tracks = this.microphone?.getAudioTracks() ?? [];
    const wasOpen = tracks.some(track => track.enabled);
    for (const track of tracks) track.enabled = !muted;
    if (muted && wasOpen) this.finishListen(null);
  }

  private finishListen(answer: string | null): void {
    const waiter = this.transcriptWaiter;
    if (!waiter) return;
    this.transcriptWaiter = null;
    window.clearTimeout(waiter.timer);
    waiter.resolve(answer);
  }

  private send(event: unknown): void {
    if (!this.channel || this.channel.readyState !== "open") throw new Error("brain_coach_voice_disconnected");
    this.channel.send(JSON.stringify(event));
  }

  private handleEvent = (message: MessageEvent<string>) => {
    let event: RealtimeEvent;
    try { event = JSON.parse(message.data) as RealtimeEvent; } catch { return; }
    if (event.type === "input_audio_buffer.speech_started" && event.item_id) {
      if (this.microphone?.getAudioTracks().some(track => track.enabled)) {
        this.transcriptWaiter?.items.add(event.item_id);
      }
      return;
    }
    if (event.type === "conversation.item.input_audio_transcription.completed") {
      // A late transcript from a muted or timed-out turn cannot answer the retry.
      if (event.item_id && this.transcriptWaiter?.items.has(event.item_id)) {
        this.finishListen(event.transcript?.trim() || null);
      }
      return;
    }
    if (event.type === "conversation.item.input_audio_transcription.failed") {
      // A failure is scoped to the audio item that opened this listen window.
      // Late failures from a muted or timed-out attempt must not cancel its retry.
      if (event.item_id && this.transcriptWaiter?.items.has(event.item_id)) {
        this.finishListen(null);
      }
    }
  };

  async connect(opts: { language:string; instructions:string }): Promise<void> {
    this.language = opts.language || "en-US";
    const peer = new RTCPeerConnection();
    this.peer = peer;
    const channel = peer.createDataChannel("oai-events");
    this.channel = channel;
    const microphone = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    if (this.lifetime.signal.aborted) {
      microphone.getTracks().forEach(track => track.stop());
      throw new Error("brain_coach_voice_closed");
    }
    this.microphone = microphone;
    microphone.getAudioTracks().forEach(track => {
      track.enabled = false;
      peer.addTrack(track, microphone);
    });
    channel.addEventListener("message", this.handleEvent);
    peer.addEventListener("connectionstatechange", () => {
      if (["disconnected", "failed"].includes(peer.connectionState)) this.connectionCallback("disconnected");
      if (peer.connectionState === "connected") {
        if (this.connectedOnce) this.connectionCallback("reconnected");
        this.connectedOnce = true;
      }
    });
    const offer = await peer.createOffer();
    await peer.setLocalDescription(offer);
    // Studio takes one offer. Include gathered candidates when they are ready.
    if (peer.iceGatheringState === "gathering") await new Promise<void>(resolve => {
      const finish = () => {
        window.clearTimeout(timer);
        peer.removeEventListener("icegatheringstatechange", changed);
        this.lifetime.signal.removeEventListener("abort", finish);
        resolve();
      };
      const changed = () => { if (peer.iceGatheringState === "complete") finish(); };
      const timer = window.setTimeout(finish, 1000);
      peer.addEventListener("icegatheringstatechange", changed);
      this.lifetime.signal.addEventListener("abort", finish, { once: true });
    });
    if (this.lifetime.signal.aborted) throw new Error("brain_coach_voice_closed");
    const sdp = await this.exchangeOffer(peer.localDescription?.sdp ?? offer.sdp!, this.lifetime.signal);
    await peer.setRemoteDescription({ type: "answer", sdp });
    await this.prepareChannel(channel, opts.language, opts.instructions);
  }

  async say(text: string): Promise<void> {
    if (this.speechWaiter) throw new Error("brain_coach_voice_speech_busy");
    if (this.lifetime.signal.aborted || this.channel?.readyState !== "open") throw new Error("brain_coach_voice_closed");
    const synthesis = window.speechSynthesis;
    if (!synthesis || typeof SpeechSynthesisUtterance === "undefined") {
      throw new Error("brain_coach_voice_speech_unavailable");
    }
    await new Promise<void>((resolve, reject) => {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = this.language;
      const language = this.language.toLowerCase();
      const localeVoice = synthesis.getVoices().find(voice => voice.lang.toLowerCase() === language)
        ?? synthesis.getVoices().find(voice => voice.lang.toLowerCase().split("-")[0] === language.split("-")[0]);
      if (localeVoice) utterance.voice = localeVoice;
      const finish = (error?: Error) => {
        const waiter = this.speechWaiter;
        if (!waiter) return;
        window.clearTimeout(waiter.timer);
        this.speechWaiter = null;
        if (error) reject(error); else resolve();
      };
      const timer = window.setTimeout(() => {
        synthesis.cancel();
        finish(new Error("brain_coach_voice_speech_timeout"));
      }, 30_000);
      this.speechWaiter = { resolve, reject, timer };
      utterance.onend = () => finish();
      utterance.onerror = () => finish(new Error("brain_coach_voice_speech_failed"));
      // Exercise prompts are deterministic content. A local speech renderer can
      // pronounce the supplied string but cannot invent an answer, switch copy,
      // or continue the conversation on its own.
      synthesis.speak(utterance);
    });
  }

  async listen(opts: { kind:BrainCoachAnswerKind; timeoutMs:number }): Promise<string | null> {
    if (this.transcriptWaiter) throw new Error("brain_coach_voice_listen_busy");
    // Drop any muted inter-turn audio before arming the next answer window.
    this.send({ type: "input_audio_buffer.clear" });
    return new Promise(resolve => {
      const timer = window.setTimeout(() => this.finishListen(null), opts.timeoutMs);
      this.transcriptWaiter = { resolve, timer, items: new Set() };
    });
  }

  async close(): Promise<void> {
    this.lifetime.abort();
    this.finishListen(null);
    if (this.speechWaiter) {
      window.clearTimeout(this.speechWaiter.timer);
      this.speechWaiter.reject(new Error("brain_coach_voice_closed"));
      this.speechWaiter = null;
    }
    window.speechSynthesis?.cancel();
    this.microphone?.getTracks().forEach(track => track.stop());
    this.channel?.close();
    this.peer?.close();
    this.microphone = null; this.channel = null; this.peer = null;
  }
}
