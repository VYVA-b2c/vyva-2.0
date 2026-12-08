import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiFetch } from "@/lib/queryClient";
import { StudioBrainCoachVoiceRunner } from "./studioRealtime";

vi.mock("@/lib/queryClient", () => ({ apiFetch: vi.fn() }));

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

  close() {
    this.readyState = "closed";
  }
}

class FakePeerConnection extends EventTarget {
  connectionState: RTCPeerConnectionState = "new";
  readonly channel = new FakeDataChannel();

  createDataChannel() {
    return this.channel as unknown as RTCDataChannel;
  }

  async createOffer(): Promise<RTCSessionDescriptionInit> {
    return { type: "offer", sdp: "v=0\r\nclient-offer" };
  }

  async setLocalDescription() {}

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

    await runner.stop();
    await running;

    expect(outcome).toBe("resolved");
    expect(stopTrack).toHaveBeenCalledTimes(1);
  });
});
