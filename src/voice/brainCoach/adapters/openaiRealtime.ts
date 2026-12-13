import { StubBrainCoachVoiceProvider } from "./stub";
import { apiFetch } from "@/lib/queryClient";
import type { BrainCoachAnswerKind, BrainCoachConnectionState, VoiceProvider } from "../types";

type RealtimeEvent = {
  type?: string;
  transcript?: string;
  item_id?: string;
  response?: { status?: string };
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
  private audio: HTMLAudioElement | null = null;
  private connectionCallback: (state: BrainCoachConnectionState) => void = () => {};
  private transcriptWaiter: { resolve:(value:string|null)=>void; timer:number; items:Set<string> } | null = null;
  private speechWaiter: { resolve:()=>void; reject:(error:Error)=>void; timer:number } | null = null;
  private connectedOnce = false;
  private language = "en";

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
              turn_detection: { type: "server_vad", create_response: false, interrupt_response: false } } } } });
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
    // response.done can arrive while the WebRTC output buffer is still playing.
    if (event.type === "output_audio_buffer.stopped") {
      const waiter = this.speechWaiter;
      if (!waiter) return;
      window.clearTimeout(waiter.timer);
      this.speechWaiter = null;
      waiter.resolve();
      return;
    }
    const speechFailed = event.type === "response.done" && event.response?.status !== "completed";
    if ((event.type === "error" || speechFailed) && this.speechWaiter) {
      const waiter = this.speechWaiter;
      window.clearTimeout(waiter.timer);
      this.speechWaiter = null;
      waiter.reject(new Error(event.error?.message || "brain_coach_voice_provider_error"));
    }
  };

  async connect(opts: { language:string; instructions:string }): Promise<void> {
    this.language = opts.language.split("-")[0]?.toLowerCase() || "en";
    const peer = new RTCPeerConnection();
    this.peer = peer;
    const channel = peer.createDataChannel("oai-events");
    this.channel = channel;
    const microphone = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (this.lifetime.signal.aborted) {
      microphone.getTracks().forEach(track => track.stop());
      throw new Error("brain_coach_voice_closed");
    }
    this.microphone = microphone;
    microphone.getAudioTracks().forEach(track => {
      track.enabled = false;
      peer.addTrack(track, microphone);
    });
    const audio = new Audio();
    audio.autoplay = true;
    peer.addEventListener("track", event => { audio.srcObject = event.streams[0] ?? new MediaStream([event.track]); });
    channel.addEventListener("message", this.handleEvent);
    peer.addEventListener("connectionstatechange", () => {
      if (["disconnected", "failed"].includes(peer.connectionState)) this.connectionCallback("disconnected");
      if (peer.connectionState === "connected") {
        if (this.connectedOnce) this.connectionCallback("reconnected");
        this.connectedOnce = true;
      }
    });
    this.audio = audio;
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
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.speechWaiter = null;
        reject(new Error("brain_coach_voice_speech_timeout"));
      }, 30_000);
      this.speechWaiter = { resolve, reject, timer };
      try {
        const instructions: Record<string, string> = {
          en: `Say only the following text, exactly once and with no added words. Never solve, answer, repeat, or correct its content: ${JSON.stringify(text)}`,
          es: `Di únicamente el texto siguiente, exactamente una vez y sin añadir palabras. Nunca resuelvas, respondas, repitas ni corrijas su contenido: ${JSON.stringify(text)}`,
          de: `Sprich ausschließlich den folgenden Text, genau einmal und ohne zusätzliche Wörter. Löse, beantworte, wiederhole oder korrigiere seinen Inhalt niemals: ${JSON.stringify(text)}`,
          fr: `Prononcez uniquement le texte suivant, exactement une fois et sans ajouter de mots. Ne résolvez, ne répondez, ne répétez et ne corrigez jamais son contenu : ${JSON.stringify(text)}`,
          pt: `Diga apenas o texto seguinte, exatamente uma vez e sem acrescentar palavras. Nunca resolva, responda, repita ou corrija o conteúdo: ${JSON.stringify(text)}`,
        };
        this.send({
          type: "response.create",
          response: {
            // Spoken prompts are renderer output, not assistant conversation.
            // Empty input removes prior member speech and Studio context; none
            // prevents the rendered prompt from entering later response context.
            conversation: "none",
            input: [],
            output_modalities: ["audio"],
            instructions: instructions[this.language] ?? instructions.en,
          },
        });
      } catch (error) {
        window.clearTimeout(timer);
        this.speechWaiter = null;
        reject(error);
      }
    });
  }

  async listen(opts: { kind:BrainCoachAnswerKind; timeoutMs:number }): Promise<string | null> {
    if (this.transcriptWaiter) throw new Error("brain_coach_voice_listen_busy");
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
    this.microphone?.getTracks().forEach(track => track.stop());
    this.channel?.close();
    this.peer?.close();
    if (this.audio) this.audio.srcObject = null;
    this.microphone = null; this.channel = null; this.peer = null; this.audio = null;
  }
}
