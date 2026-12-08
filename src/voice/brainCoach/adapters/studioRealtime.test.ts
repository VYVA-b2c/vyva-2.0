import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiFetch } from "@/lib/queryClient";
import { StudioBrainCoachVoiceRunner } from "./studioRealtime";

vi.mock("@/lib/queryClient", () => ({ apiFetch: vi.fn() }));

let latestPeer: FakePeerConnection | null = null;

class FakeDataChannel extends EventTarget {
  readyState: RTCDataChannelState = "connecting";
  sent: string[] = [];

  send(value: string) {
    this.sent.push(value);
  }

  open() {
    this.readyState = "open";
    this.dispatchEvent(new Event("open"));
  }

  receive(value: unknown) {
    this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(value) }));
  }

  close() {
    this.readyState = "closed";
  }
}

class FakePeerConnection extends EventTarget {
  connectionState: RTCPeerConnectionState = "new";
  iceGatheringState: RTCIceGatheringState = "complete";
  localDescription: RTCSessionDescription | null = null;
  readonly channel = new FakeDataChannel();

  constructor() {
    super();
    latestPeer = this;
  }

  createDataChannel() {
    return this.channel as unknown as RTCDataChannel;
  }

  async createOffer(): Promise<RTCSessionDescriptionInit> {
    return { type: "offer", sdp: "v=0\r\nclient-offer" };
  }

  async setLocalDescription(description: RTCSessionDescriptionInit) {
    this.localDescription = description as RTCSessionDescription;
  }

  async setRemoteDescription() {
    this.connectionState = "connected";
    this.channel.open();
    this.dispatchEvent(new Event("connectionstatechange"));
  }

  addTrack() {}

  close() {
    this.connectionState = "closed";
  }
}

class FakeGatheringPeerConnection extends FakePeerConnection {
  iceGatheringState: RTCIceGatheringState = "new";

  async setLocalDescription(description: RTCSessionDescriptionInit) {
    await super.setLocalDescription(description);
    window.setTimeout(() => {
      this.localDescription = {
        type: "offer",
        sdp: "v=0\r\nclient-offer\r\na=candidate:gathered",
      } as RTCSessionDescription;
      this.iceGatheringState = "complete";
      this.dispatchEvent(new Event("icegatheringstatechange"));
    }, 3_000);
  }
}

class FakeAudio {
  autoplay = false;
  srcObject: MediaProvider | null = null;
  play = vi.fn(async () => undefined);
}

describe("StudioBrainCoachVoiceRunner", () => {
  const originalMediaDevices = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
  const stopTrack = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    stopTrack.mockReset();
    latestPeer = null;
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: vi.fn(async () => ({
          getTracks: () => [{ stop: stopTrack }],
        })),
      },
    });
    vi.stubGlobal("RTCPeerConnection", FakePeerConnection);
    vi.stubGlobal("Audio", FakeAudio);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    if (originalMediaDevices) {
      Object.defineProperty(navigator, "mediaDevices", originalMediaDevices);
    } else {
      Reflect.deleteProperty(navigator, "mediaDevices");
    }
    vi.mocked(apiFetch).mockReset();
  });

  it("does not consume the peer-open timeout while a slow Studio preview creates its answer", async () => {
    vi.mocked(apiFetch).mockImplementation(() => new Promise<Response>((resolve) => {
      window.setTimeout(() => resolve(new Response(JSON.stringify({
        sdp: "v=0\r\nstudio-answer",
      }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })), 15_000);
    }));

    const onConnected = vi.fn();
    const controller = {
      invoke: vi.fn(),
      noteParticipantTurn: vi.fn(),
      stage: vi.fn(async () => undefined),
      stop: vi.fn(async () => undefined),
    };
    const runner = new StudioBrainCoachVoiceRunner("pilot", onConnected, controller as never);
    let outcome: "pending" | "resolved" | "rejected" = "pending";
    const running = runner.run("pilot").then(
      () => { outcome = "resolved"; },
      () => { outcome = "rejected"; },
    );

    await vi.advanceTimersByTimeAsync(15_000);

    expect(onConnected).toHaveBeenCalledTimes(1);
    expect(outcome).toBe("pending");
    const opening = latestPeer!.channel.sent.map((value) => JSON.parse(value) as {
      response?:{instructions?:string;tool_choice?:string};
    }).find((event) => event.response?.instructions);
    expect(opening?.response).toEqual({
      instructions:"Welcome to VIVA Brain Coach. Would you like to start?",
      tool_choice:"none",
    });
    expect(opening?.response?.instructions).not.toMatch(/\bVYVA\b/);
    expect(opening?.response?.instructions).not.toMatch(/pronounce|model-facing|spoken brand|speak exactly/i);

    latestPeer!.channel.receive({
      type:"conversation.item.created",
      item:{ type:"message", role:"user" },
    });
    expect(controller.noteParticipantTurn).toHaveBeenCalledWith();

    latestPeer!.channel.receive({
      type:"conversation.item.input_audio_transcription.completed",
      transcript:"yes",
    });
    expect(controller.noteParticipantTurn).toHaveBeenCalledWith("yes");

    await runner.stop();
    await running;

    expect(outcome).toBe("resolved");
    expect(stopTrack).toHaveBeenCalledTimes(1);
  });

  it("waits for ICE gathering and sends the finalized local SDP", async () => {
    vi.stubGlobal("RTCPeerConnection", FakeGatheringPeerConnection);
    vi.mocked(apiFetch).mockResolvedValue(new Response(JSON.stringify({
      sdp: "v=0\r\nstudio-answer",
    }), {
      status: 200,
      headers: { "content-type": "application/json" },
    }));

    const controller = {
      invoke: vi.fn(),
      stage: vi.fn(async () => undefined),
      stop: vi.fn(async () => undefined),
    };
    const runner = new StudioBrainCoachVoiceRunner("pilot", vi.fn(), controller as never);
    const running = runner.run("pilot");

    await vi.advanceTimersByTimeAsync(2_999);
    expect(apiFetch).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(apiFetch).toHaveBeenCalledTimes(1);
    const request = vi.mocked(apiFetch).mock.calls[0]?.[1];
    expect(JSON.parse(String(request?.body))).toEqual({
      sdp: "v=0\r\nclient-offer\r\na=candidate:gathered",
    });

    await runner.stop();
    await running;
  });

  it("keeps the live conversation open after one practice and accepts a same-call restart", async () => {
    vi.mocked(apiFetch).mockResolvedValue(new Response(JSON.stringify({
      sdp: "v=0\r\nstudio-answer",
    }), {
      status: 200,
      headers: { "content-type": "application/json" },
    }));
    const controller = {
      invoke: vi.fn(async (name: string) => name === "submit_brain_coach_answer"
        ? { ok:true, state:"completed", done:true, feedback:"correct", spoken_feedback:"That's right." }
        : { ok:true, state:"in_progress", done:false }),
      stage: vi.fn(async () => undefined),
      stop: vi.fn(async () => undefined),
    };
    const runner = new StudioBrainCoachVoiceRunner("pilot", vi.fn(), controller as never);
    const running = runner.run("pilot");
    await vi.advanceTimersByTimeAsync(0);

    const peer = latestPeer;
    expect(peer).not.toBeNull();
    peer!.channel.receive({
      type:"response.function_call_arguments.done",
      name:"submit_brain_coach_answer",
      call_id:"complete-1",
      arguments:JSON.stringify({ step_index:1, answer:"Elsie" }),
    });
    await vi.advanceTimersByTimeAsync(0);

    const sent = peer!.channel.sent.map((value) => JSON.parse(value) as {
      type?:string;
      response?:{instructions?:string;tool_choice?:string};
    });
    const followUp = sent.find((event) => event.response?.instructions?.includes("another practice now"));
    expect(followUp?.response?.instructions).toBe("That's right. This Brain Coach practice is complete. Would you like to do another practice now?");
    expect(followUp?.response?.instructions).not.toMatch(/tell|ask|tool|session|program_key/i);
    expect(followUp?.response?.tool_choice).toBe("none");

    peer!.channel.receive({ type:"response.done" });
    await vi.advanceTimersByTimeAsync(12_000);
    expect(peer!.connectionState).toBe("connected");

    peer!.channel.receive({
      type:"response.function_call_arguments.done",
      name:"start_brain_coach_session",
      call_id:"restart-1",
      arguments:JSON.stringify({ program_key:"pilot", confirmed_opt_in:true }),
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(controller.invoke).toHaveBeenLastCalledWith("start_brain_coach_session", { program_key:"pilot", confirmed_opt_in:true });

    await runner.stop();
    await running;
  });

  it("closes only after Studio explicitly ends the completed conversation", async () => {
    vi.mocked(apiFetch).mockResolvedValue(new Response(JSON.stringify({
      sdp: "v=0\r\nstudio-answer",
    }), {
      status: 200,
      headers: { "content-type": "application/json" },
    }));
    const controller = {
      invoke: vi.fn(async () => ({ ok:true, state:"completed", done:true, ended:true })),
      stage: vi.fn(async () => undefined),
      stop: vi.fn(async () => undefined),
    };
    const runner = new StudioBrainCoachVoiceRunner("pilot", vi.fn(), controller as never);
    const running = runner.run("pilot");
    await vi.advanceTimersByTimeAsync(0);

    const peer = latestPeer;
    expect(peer).not.toBeNull();
    peer!.channel.receive({
      type:"response.function_call_arguments.done",
      name:"end_conversation",
      call_id:"end-1",
      arguments:"{}",
    });
    await vi.advanceTimersByTimeAsync(0);
    peer!.channel.receive({ type:"output_audio_buffer.stopped" });
    await vi.advanceTimersByTimeAsync(0);

    await running;
    expect(peer!.connectionState).toBe("closed");
    expect(controller.stop).not.toHaveBeenCalled();
  });

  it("keeps the call open when an incomplete practice is abandoned for restart", async () => {
    vi.mocked(apiFetch).mockResolvedValue(new Response(JSON.stringify({
      sdp: "v=0\r\nstudio-answer",
    }), {
      status: 200,
      headers: { "content-type": "application/json" },
    }));
    const controller = {
      invoke: vi.fn(async (name: string) => name === "abandon_brain_coach_session"
        ? { ok:true, state:"abandoned", abandoned:true, restart_requested:true }
        : { ok:true, state:"in_progress", abandoned:false }),
      stage: vi.fn(async () => undefined),
      stop: vi.fn(async () => undefined),
    };
    const runner = new StudioBrainCoachVoiceRunner("pilot", vi.fn(), controller as never);
    const running = runner.run("pilot");
    await vi.advanceTimersByTimeAsync(0);

    const peer = latestPeer;
    expect(peer).not.toBeNull();
    peer!.channel.receive({
      type:"response.function_call_arguments.done",
      name:"abandon_brain_coach_session",
      call_id:"abandon-restart-1",
      arguments:JSON.stringify({ reason:"restart", confirmed:true }),
    });
    await vi.advanceTimersByTimeAsync(0);
    peer!.channel.receive({ type:"response.done" });
    await vi.advanceTimersByTimeAsync(12_000);

    expect(peer!.connectionState).toBe("connected");
    const sent = peer!.channel.sent.map((value) => JSON.parse(value) as {
      response?:{instructions?:string};
    });
    expect(sent.some((event) => event.response?.instructions?.includes("Immediately call start_brain_coach_session"))).toBe(true);

    peer!.channel.receive({
      type:"response.function_call_arguments.done",
      name:"start_brain_coach_session",
      call_id:"restart-after-abandon-1",
      arguments:JSON.stringify({ program_key:"pilot", confirmed_opt_in:true }),
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(controller.invoke).toHaveBeenLastCalledWith("start_brain_coach_session", { program_key:"pilot", confirmed_opt_in:true });

    await runner.stop();
    await running;
  });
});
