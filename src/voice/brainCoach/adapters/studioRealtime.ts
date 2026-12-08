import { apiFetch } from "@/lib/queryClient";
import { StudioBrainCoachToolController } from "../studioTools";

type RealtimeEvent = {
  type?: string;
  name?: string;
  call_id?: string;
  arguments?: string;
  error?: { message?: string };
};

type OfferResponse = { sdp?:string };

const feedbackInstruction = (feedback: unknown): string | null => {
  if (feedback === "correct") return "Say exactly one brief warm response such as: That’s right.";
  if (feedback === "partly_correct") return "Say exactly one brief warm response such as: You got part of that.";
  if (feedback === "incorrect") return "Say exactly one brief encouraging response such as: Not quite, but good try.";
  if (feedback === "unavailable") return "Say exactly one neutral response such as: Thanks. Let’s keep going. Do not claim it was right or wrong.";
  return null;
};

const exactSpokenFeedbackInstruction = (output: Record<string, unknown>): string | null => {
  if (typeof output.spoken_feedback === "string" && output.spoken_feedback.trim()) {
    return `Say exactly this sentence once: ${output.spoken_feedback.trim()}`;
  }
  return feedbackInstruction(output.feedback);
};

const waitForIceGathering = async (peer: RTCPeerConnection, timeoutMs = 5_000): Promise<void> => {
  if (peer.iceGatheringState === "complete") return;
  await new Promise<void>((resolve) => {
    let timer: number | null = null;
    const finish = () => {
      peer.removeEventListener("icegatheringstatechange", handleStateChange);
      if (timer !== null) window.clearTimeout(timer);
      resolve();
    };
    const handleStateChange = () => {
      if (peer.iceGatheringState === "complete") finish();
    };
    peer.addEventListener("icegatheringstatechange", handleStateChange);
    timer = window.setTimeout(finish, timeoutMs);
    handleStateChange();
  });
};

export class StudioBrainCoachVoiceRunner {
  private peer: RTCPeerConnection | null = null;
  private channel: RTCDataChannel | null = null;
  private microphone: MediaStream | null = null;
  private audio: HTMLAudioElement | null = null;
  private controller: StudioBrainCoachToolController;
  private connectedOnce = false;
  private running = false;
  private closed = false;
  private closeAfterResponse = false;
  private closeTimer: number | null = null;
  private toolQueue: Promise<void> = Promise.resolve();
  private resolveRun: (() => void) | null = null;
  private rejectRun: ((error: Error) => void) | null = null;

  constructor(
    private readonly programKey: string,
    onConnected: () => void = () => {},
    controller?: StudioBrainCoachToolController,
  ) {
    this.onConnected = onConnected;
    this.controller = controller ?? new StudioBrainCoachToolController(programKey);
  }

  private readonly onConnected: () => void;

  private send(event: unknown) {
    if (!this.channel || this.channel.readyState !== "open") throw new Error("brain_coach_voice_disconnected");
    this.channel.send(JSON.stringify(event));
  }

  private parseArguments(value: string | undefined): Record<string, unknown> {
    if (!value) return {};
    try {
      const parsed = JSON.parse(value) as unknown;
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
    } catch { return {}; }
  }

  private queueTool(event: RealtimeEvent) {
    this.toolQueue = this.toolQueue.then(async () => {
      if (this.closed || !event.call_id || !event.name) return;
      let output: Record<string, unknown>;
      try {
        output = await this.controller.invoke(event.name, this.parseArguments(event.arguments));
      } catch {
        output = { ok:false, error:"The Brain Coach session action was rejected. Ask the participant to try again." };
      }
      if (this.closed) return;
      this.send({
        type:"conversation.item.create",
        item:{ type:"function_call_output", call_id:event.call_id, output:JSON.stringify(output) },
      });
      if (output.ended === true) {
        this.closeAfterResponse = true;
      }
      const feedback = exactSpokenFeedbackInstruction(output);
      if (output.abandoned === true) {
        this.send({
          type:"response.create",
          response:{
            instructions:[
              "The incomplete Brain Coach practice has been abandoned.",
              `If the participant asked to restart, immediately call start_brain_coach_session with program_key ${this.programKey} and begin the fresh session from its first returned step.`,
              "If they asked to stop instead, say a brief goodbye and call end_conversation with no arguments.",
              "Do not end the conversation when the participant asked to restart.",
            ].join(" "),
          },
        });
      } else if (output.done === true && output.ended !== true) {
        this.send({
          type:"response.create",
          response:{
            instructions:[
              ...(feedback ? [feedback] : []),
              "Tell the participant their Brain Coach practice is complete.",
              "Ask whether they want to do another practice now.",
              `If they say yes, call start_brain_coach_session with program_key ${this.programKey} and continue with only the returned questions.`,
              "If they say no, say a brief goodbye and call end_conversation with no arguments.",
              "Do not end the conversation while waiting for their answer.",
            ].join(" "),
          },
        });
      } else if (feedback) {
        this.send({
          type:"response.create",
          response:{
            instructions:[
              feedback,
              "Then continue naturally with only the exact next prompt or questions returned by the tool.",
              "Keep it short. Do not mention scoring, points, checking, processing, or tool use.",
            ].join(" "),
          },
        });
      } else {
        this.send({ type:"response.create" });
      }
    }).catch((error) => { void this.finish(true, false, error instanceof Error ? error : new Error("brain_coach_tool_failed")); });
  }

  private handleEvent = (message: MessageEvent<string>) => {
    let event: RealtimeEvent;
    try { event = JSON.parse(message.data) as RealtimeEvent; } catch { return; }
    if (event.type === "response.function_call_arguments.done") {
      this.queueTool(event);
      return;
    }
    if (event.type === "output_audio_buffer.stopped" && this.closeAfterResponse) {
      void this.finish(false);
      return;
    }
    if (event.type === "response.done" && this.closeAfterResponse && this.closeTimer === null) {
      this.closeTimer = window.setTimeout(() => { void this.finish(false); }, 12_000);
      return;
    }
    if (event.type === "error") {
      void this.finish(true, false, new Error(event.error?.message || "brain_coach_voice_provider_error"));
    }
  };

  private async finish(abandon: boolean, keepalive = false, error?: Error) {
    if (this.closed) return;
    this.closed = true;
    if (this.closeTimer !== null) window.clearTimeout(this.closeTimer);
    this.closeTimer = null;
    if (abandon) await this.controller.stop(keepalive).catch(() => {});
    this.microphone?.getTracks().forEach((track) => track.stop());
    this.channel?.close();
    this.peer?.close();
    if (this.audio) this.audio.srcObject = null;
    this.microphone = null;
    this.channel = null;
    this.peer = null;
    this.audio = null;
    this.running = false;
    if (error) this.rejectRun?.(error); else this.resolveRun?.();
    this.resolveRun = null;
    this.rejectRun = null;
  }

  async run(programKey: string): Promise<void> {
    if (this.running) throw new Error("brain_coach_voice_already_running");
    if (programKey !== this.programKey) throw new Error("brain_coach_voice_program_changed");
    this.running = true;
    this.closed = false;
    const completion = new Promise<void>((resolve, reject) => {
      this.resolveRun = resolve;
      this.rejectRun = reject;
    });
    try {
      const peer = new RTCPeerConnection();
      const channel = peer.createDataChannel("oai-events");
      const microphone = await navigator.mediaDevices.getUserMedia({ audio:true });
      microphone.getTracks().forEach((track) => peer.addTrack(track, microphone));
      const audio = new Audio();
      audio.autoplay = true;
      peer.addEventListener("track", (event) => {
        audio.srcObject = event.streams[0] ?? new MediaStream([event.track]);
        void audio.play().catch(() => undefined);
      });
      channel.addEventListener("message", this.handleEvent);
      peer.addEventListener("connectionstatechange", () => {
        if (peer.connectionState === "connected") {
          if (this.connectedOnce) void this.controller.stage("reconnected").catch(() => {});
          this.connectedOnce = true;
        } else if (peer.connectionState === "disconnected") {
          void this.controller.stage("disconnected").catch(() => {});
        } else if (peer.connectionState === "failed") {
          void this.finish(true, false, new Error("brain_coach_voice_connect_failed"));
        }
      });
      this.peer = peer;
      this.channel = channel;
      this.microphone = microphone;
      this.audio = audio;

      const opened = new Promise<void>((resolve, reject) => {
        channel.addEventListener("open", () => {
          this.onConnected();
          this.send({
            type:"response.create",
            response:{ instructions:"Welcome the participant briefly and ask whether they want to start their Brain Coach voice practice. Do not start or read an activity until they explicitly agree." },
          });
          resolve();
        }, { once:true });
        channel.addEventListener("error", () => {
          reject(new Error("brain_coach_voice_connect_failed"));
        }, { once:true });
      });
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      // The Studio endpoint returns one SDP answer and does not receive trickled
      // ICE candidates. Send the browser's gathered local description rather
      // than the candidate-free object returned by createOffer().
      await waitForIceGathering(peer);
      const localSdp = peer.localDescription?.sdp;
      if (!localSdp?.startsWith("v=0")) throw new Error("brain_coach_voice_connect_failed");
      const response = await apiFetch("/api/brain-coach/voice-offer", {
        method:"POST",
        headers:{ "content-type":"application/json" },
        body:JSON.stringify({ sdp:localSdp }),
        signal:AbortSignal.timeout(25_000),
      });
      const result = await response.json().catch(() => null) as OfferResponse | null;
      if (!response.ok || !result?.sdp?.startsWith("v=0")) throw new Error("brain_coach_voice_connect_failed");
      await peer.setRemoteDescription({ type:"answer", sdp:result.sdp });
      let openTimer: number | null = null;
      try {
        await Promise.race([
          opened,
          new Promise<void>((_resolve, reject) => {
            // The Studio preview may need time to wake and produce its SDP answer.
            // Only time the peer/data-channel opening after that answer is applied.
            openTimer = window.setTimeout(
              () => reject(new Error("brain_coach_voice_connect_timeout")),
              20_000,
            );
          }),
        ]);
      } finally {
        if (openTimer !== null) window.clearTimeout(openTimer);
      }
    } catch (error) {
      const failure = error instanceof Error ? error : new Error("brain_coach_voice_connect_failed");
      // Keep the diagnostic local and content-free: never log audio, transcript,
      // answers, or scoring data.
      console.warn("[brain-coach/voice] transport failed", failure.message);
      await this.finish(true, false, failure);
    }
    return completion;
  }

  async stop(keepalive = false): Promise<void> {
    await this.finish(true, keepalive);
  }
}
