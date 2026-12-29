import { StubBrainCoachVoiceProvider } from "./stub";
import { apiFetch } from "@/lib/queryClient";
import type { BrainCoachAnswerKind, BrainCoachConnectionState, VoiceProvider } from "../types";

type RealtimeEvent = {
  type?: string;
  transcript?: string;
  delta?: string;
  item_id?: string;
  response_id?: string;
  response?: { id?: string; status?: string; metadata?: Record<string, string> };
  error?: { message?: string };
};

type SpeechWaiter = {
  resolve: () => void;
  reject: (error: Error) => void;
  timer: number;
  speechId: string;
  expected: string;
  transcript: string;
  responseId?: string;
  transcriptDone: boolean;
  responseDone: boolean;
  playbackStopped: boolean;
  playbackStarted: boolean;
  recorder: MediaRecorder;
  chunks: Blob[];
  objectUrl?: string;
};

const spokenDigitTokens: Record<string, string> = {
  zero: "0", cero: "0", zéro: "0", null: "0",
  one: "1", uno: "1", una: "1", un: "1", une: "1", eins: "1", ein: "1", eine: "1", um: "1", uma: "1",
  two: "2", dos: "2", deux: "2", zwei: "2", dois: "2", duas: "2",
  three: "3", tres: "3", trois: "3", drei: "3", três: "3",
  four: "4", cuatro: "4", quatre: "4", vier: "4", quatro: "4",
  five: "5", cinco: "5", cinq: "5", fünf: "5", funf: "5",
  six: "6", seis: "6", sechs: "6",
  seven: "7", siete: "7", sept: "7", sieben: "7", sete: "7",
  eight: "8", ocho: "8", huit: "8", acht: "8", oito: "8",
  nine: "9", nueve: "9", neuf: "9", neun: "9", nove: "9",
};

function comparableSpeech(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean)
    .map(token => spokenDigitTokens[token] ?? token)
    .join(" ");
}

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
  private remoteStream: MediaStream | null = null;
  private audio: HTMLAudioElement | null = null;
  private connectionCallback: (state: BrainCoachConnectionState) => void = () => {};
  private transcriptWaiter: { resolve:(value:string|null)=>void; timer:number; items:Set<string> } | null = null;
  private speechWaiter: SpeechWaiter | null = null;
  private speechSequence = 0;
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

  private finishSpeech(): void {
    const waiter = this.speechWaiter;
    if (!waiter || !waiter.transcriptDone || !waiter.responseDone || !waiter.playbackStopped || waiter.playbackStarted) return;
    waiter.playbackStarted = true;
    const play = async () => {
      if (this.speechWaiter !== waiter) return;
      const audio = this.audio;
      const blob = new Blob(waiter.chunks, { type: waiter.recorder.mimeType || "audio/webm" });
      if (!audio || blob.size === 0) {
        this.failSpeech("brain_coach_voice_speech_unavailable");
        return;
      }
      const objectUrl = URL.createObjectURL(blob);
      waiter.objectUrl = objectUrl;
      audio.onended = () => {
        if (this.speechWaiter !== waiter) return;
        this.speechWaiter = null;
        window.clearTimeout(waiter.timer);
        URL.revokeObjectURL(objectUrl);
        audio.removeAttribute("src");
        waiter.resolve();
      };
      audio.onerror = () => this.failSpeech("brain_coach_voice_speech_failed");
      audio.src = objectUrl;
      try { await audio.play(); }
      catch { this.failSpeech("brain_coach_voice_speech_failed"); }
    };
    if (waiter.recorder.state === "inactive") void play();
    else {
      waiter.recorder.addEventListener("stop", () => { void play(); }, { once: true });
      waiter.recorder.stop();
    }
  }

  private failSpeech(message: string): void {
    const waiter = this.speechWaiter;
    if (!waiter) return;
    this.speechWaiter = null;
    window.clearTimeout(waiter.timer);
    if (waiter.recorder.state !== "inactive") waiter.recorder.stop();
    waiter.chunks.length = 0;
    if (waiter.objectUrl) URL.revokeObjectURL(waiter.objectUrl);
    if (this.audio) {
      this.audio.pause();
      this.audio.removeAttribute("src");
    }
    try {
      if (waiter.responseId) this.send({ type: "response.cancel", response_id: waiter.responseId });
      this.send({ type: "output_audio_buffer.clear" });
    } catch { /* the original failure is the useful one */ }
    waiter.reject(new Error(message));
  }

  private speechEventMatches(event: RealtimeEvent, waiter: SpeechWaiter): boolean {
    if (event.response_id && waiter.responseId) return event.response_id === waiter.responseId;
    if (event.response?.id && waiter.responseId) return event.response.id === waiter.responseId;
    return true;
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
      return;
    }
    const speech = this.speechWaiter;
    if (!speech) return;
    if (event.type === "response.created") {
      if (event.response?.metadata?.brain_coach_speech_id !== speech.speechId) return;
      speech.responseId = event.response.id;
      return;
    }
    if (!this.speechEventMatches(event, speech)) return;
    if (event.type === "response.output_audio_transcript.delta") {
      speech.transcript += event.delta ?? "";
      const actual = comparableSpeech(speech.transcript);
      const expected = comparableSpeech(speech.expected);
      if (actual && !expected.startsWith(actual)) this.failSpeech("brain_coach_voice_prompt_changed");
      return;
    }
    if (event.type === "response.output_audio_transcript.done") {
      speech.transcript = event.transcript ?? speech.transcript;
      if (comparableSpeech(speech.transcript) !== comparableSpeech(speech.expected)) {
        this.failSpeech("brain_coach_voice_prompt_changed");
        return;
      }
      speech.transcriptDone = true;
      this.finishSpeech();
      return;
    }
    if (event.type === "response.done") {
      if (event.response?.status !== "completed") {
        this.failSpeech("brain_coach_voice_provider_error");
        return;
      }
      speech.responseDone = true;
      this.finishSpeech();
      return;
    }
    if (event.type === "output_audio_buffer.stopped") {
      speech.playbackStopped = true;
      this.finishSpeech();
      return;
    }
    if (event.type === "error") {
      this.failSpeech(event.error?.message || "brain_coach_voice_provider_error");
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
    const audio = new Audio();
    audio.preload = "auto";
    peer.addEventListener("track", event => {
      this.remoteStream = event.streams[0] ?? new MediaStream([event.track]);
    });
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
    const remoteStream = this.remoteStream;
    if (!remoteStream || typeof MediaRecorder === "undefined") throw new Error("brain_coach_voice_speech_unavailable");
    await new Promise<void>((resolve, reject) => {
      const recorder = new MediaRecorder(remoteStream);
      const chunks: Blob[] = [];
      const timer = window.setTimeout(() => {
        this.failSpeech("brain_coach_voice_speech_timeout");
      }, 30_000);
      const speechId = `brain-coach-${Date.now()}-${++this.speechSequence}`;
      this.speechWaiter = {
        resolve, reject, timer, speechId, expected: text, transcript: "",
        transcriptDone: false, responseDone: false, playbackStopped: false, playbackStarted: false,
        recorder, chunks,
      };
      recorder.addEventListener("dataavailable", event => {
        if (event.data.size > 0) chunks.push(event.data);
      });
      recorder.addEventListener("error", () => this.failSpeech("brain_coach_voice_speech_failed"));
      const language = this.language.split("-")[0]?.toLowerCase() || "en";
      const instructions: Record<string, string> = {
        en: `Speak the exact quoted text once. Output no other words before or after it. Do not solve, answer, explain or correct it. Your entire spoken transcript must equal: ${JSON.stringify(text)}`,
        es: `Pronuncia una vez el texto exacto entre comillas. No digas ninguna otra palabra antes ni después. No lo resuelvas, respondas, expliques ni corrijas. Toda tu transcripción debe ser exactamente: ${JSON.stringify(text)}`,
        de: `Sprich den exakt zitierten Text einmal. Sage davor und danach kein weiteres Wort. Löse, beantworte, erkläre oder korrigiere ihn nicht. Dein gesamtes gesprochenes Transkript muss exakt lauten: ${JSON.stringify(text)}`,
        fr: `Prononcez une fois le texte exact entre guillemets. Ne dites aucun autre mot avant ou après. Ne le résolvez pas, n’y répondez pas, ne l’expliquez pas et ne le corrigez pas. Votre transcription complète doit être exactement : ${JSON.stringify(text)}`,
        pt: `Pronuncie uma vez o texto exato entre aspas. Não diga nenhuma outra palavra antes ou depois. Não o resolva, responda, explique ou corrija. A transcrição completa deve ser exatamente: ${JSON.stringify(text)}`,
      };
      try {
        recorder.start();
        this.send({
          type: "response.create",
          response: {
            conversation: "none",
            input: [],
            output_modalities: ["audio"],
            tools: [],
            tool_choice: "none",
            metadata: { brain_coach_speech_id: speechId },
            instructions: instructions[language] ?? instructions.en,
          },
        });
      } catch (error) {
        window.clearTimeout(timer);
        if (recorder.state !== "inactive") recorder.stop();
        this.speechWaiter = null;
        reject(error);
      }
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
    this.microphone?.getTracks().forEach(track => track.stop());
    this.channel?.close();
    this.peer?.close();
    this.audio?.pause();
    this.microphone = null; this.remoteStream = null; this.channel = null; this.peer = null; this.audio = null;
  }
}
