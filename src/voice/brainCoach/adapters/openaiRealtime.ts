import { apiFetch } from "@/lib/queryClient";
import { StubBrainCoachVoiceProvider } from "./stub";
import type { BrainCoachAnswerKind, BrainCoachConnectionState, VoiceProvider } from "../types";

type LaunchResponse = {
  provider: "openai" | "stub";
  program_key: string;
  value?: string;
  expires_at?: number;
};

type RealtimeEvent = {
  type?: string;
  transcript?: string;
  error?: { message?: string };
};

export async function loadBrainCoachVoiceLaunch(): Promise<{ programKey:string; provider:VoiceProvider }> {
  const response = await apiFetch("/api/brain-coach/voice-token", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  if (!response.ok) throw new Error("brain_coach_voice_unavailable");
  const launch = await response.json() as LaunchResponse;
  if (!launch.program_key) throw new Error("brain_coach_voice_program_missing");
  if (launch.provider === "stub") return { programKey: launch.program_key, provider: new StubBrainCoachVoiceProvider() };
  if (!launch.value) throw new Error("brain_coach_voice_token_missing");
  return { programKey: launch.program_key, provider: new OpenAIRealtimeBrainCoachVoiceProvider(launch.value) };
}

export class OpenAIRealtimeBrainCoachVoiceProvider implements VoiceProvider {
  private peer: RTCPeerConnection | null = null;
  private channel: RTCDataChannel | null = null;
  private microphone: MediaStream | null = null;
  private audio: HTMLAudioElement | null = null;
  private connectionCallback: (state: BrainCoachConnectionState) => void = () => {};
  private transcriptWaiter: { resolve:(value:string|null)=>void; timer:number } | null = null;
  private speechWaiter: { resolve:()=>void; reject:(error:Error)=>void; timer:number } | null = null;
  private connectedOnce = false;

  constructor(private readonly token: string) {}

  onConnection(cb: (state: BrainCoachConnectionState) => void): void { this.connectionCallback = cb; }

  private send(event: unknown): void {
    if (!this.channel || this.channel.readyState !== "open") throw new Error("brain_coach_voice_disconnected");
    this.channel.send(JSON.stringify(event));
  }

  private handleEvent = (message: MessageEvent<string>) => {
    let event: RealtimeEvent;
    try { event = JSON.parse(message.data) as RealtimeEvent; } catch { return; }
    if (event.type === "conversation.item.input_audio_transcription.completed") {
      const waiter = this.transcriptWaiter;
      if (!waiter) return;
      window.clearTimeout(waiter.timer);
      this.transcriptWaiter = null;
      waiter.resolve(event.transcript?.trim() || null);
      return;
    }
    if (event.type === "response.done") {
      const waiter = this.speechWaiter;
      if (!waiter) return;
      window.clearTimeout(waiter.timer);
      this.speechWaiter = null;
      this.microphone?.getAudioTracks().forEach(track => { track.enabled = true; });
      waiter.resolve();
      return;
    }
    if (event.type === "error" && this.speechWaiter) {
      const waiter = this.speechWaiter;
      window.clearTimeout(waiter.timer);
      this.speechWaiter = null;
      waiter.reject(new Error(event.error?.message || "brain_coach_voice_provider_error"));
    }
  };

  async connect(_opts: { language:string; instructions:string }): Promise<void> {
    const peer = new RTCPeerConnection();
    const channel = peer.createDataChannel("oai-events");
    const microphone = await navigator.mediaDevices.getUserMedia({ audio: true });
    microphone.getAudioTracks().forEach(track => peer.addTrack(track, microphone));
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
    this.peer = peer;
    this.channel = channel;
    this.microphone = microphone;
    this.audio = audio;

    const opened = new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error("brain_coach_voice_connect_timeout")), 10_000);
      channel.addEventListener("open", () => { window.clearTimeout(timer); resolve(); }, { once:true });
      channel.addEventListener("error", () => { window.clearTimeout(timer); reject(new Error("brain_coach_voice_connect_failed")); }, { once:true });
    });
    const offer = await peer.createOffer();
    await peer.setLocalDescription(offer);
    const response = await fetch("https://api.openai.com/v1/realtime/calls", {
      method: "POST",
      headers: { authorization:`Bearer ${this.token}`, "content-type":"application/sdp" },
      body: offer.sdp,
    });
    if (!response.ok) throw new Error("brain_coach_voice_connect_failed");
    await peer.setRemoteDescription({ type:"answer", sdp:await response.text() });
    await opened;
  }

  async say(text: string): Promise<void> {
    if (this.speechWaiter) throw new Error("brain_coach_voice_speech_busy");
    this.microphone?.getAudioTracks().forEach(track => { track.enabled = false; });
    const completion = new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.speechWaiter = null;
        this.microphone?.getAudioTracks().forEach(track => { track.enabled = true; });
        reject(new Error("brain_coach_voice_speech_timeout"));
      }, 30_000);
      this.speechWaiter = { resolve, reject, timer };
    });
    this.send({
      type:"response.create",
      response:{
        output_modalities:["audio"],
        instructions:`Read this text exactly once, with no added words: ${JSON.stringify(text)}`,
      },
    });
    await completion;
  }

  async listen(_opts: { kind:BrainCoachAnswerKind; timeoutMs:number }): Promise<string | null> {
    if (this.transcriptWaiter) throw new Error("brain_coach_voice_listen_busy");
    return new Promise(resolve => {
      const timer = window.setTimeout(() => {
        this.transcriptWaiter = null;
        resolve(null);
      }, _opts.timeoutMs);
      this.transcriptWaiter = { resolve, timer };
    });
  }

  async close(): Promise<void> {
    if (this.transcriptWaiter) {
      window.clearTimeout(this.transcriptWaiter.timer);
      this.transcriptWaiter.resolve(null);
      this.transcriptWaiter = null;
    }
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
