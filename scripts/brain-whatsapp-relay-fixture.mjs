// Run the actual signed media gateway and provider adapter with inert transports.
import { registerHooks } from "node:module";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";

export async function mockedScheduledGateway(path) {
  let handler;
  let socket;
  class FakePeer {
    iceGatheringState = "complete";
    iceConnectionState = "new";
    async setRemoteDescription() {}
    async setLocalDescription(description) { this.localDescription = description; }
    async createAnswer() {
      return { type: "answer", sdp: "v=0\r\na=candidate:1 1 UDP 1 203.0.113.7 41000 typ host\r\n" };
    }
    addTrack() {}
    close() {}
  }
  class FakeSocket extends EventTarget {
    readyState = 1;
    sent = [];
    constructor() {
      super();
      socket = this;
      queueMicrotask(() => {
        this.dispatchEvent(new Event("open"));
        this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify({
          type: "conversation_initiation_metadata",
          conversation_initiation_metadata_event: {
            agent_output_audio_format: "pcm_16000", user_input_audio_format: "pcm_16000",
          },
        }) }));
      });
    }
    send(raw) { this.sent.push(JSON.parse(raw)); }
    close() {
      if (this.readyState !== 1) return;
      this.readyState = 3;
      this.dispatchEvent(new Event("close"));
    }
  }
  const fixture = "__brainGateway_" + randomUUID();
  globalThis[fixture] = {
    createServer(fn) { handler = fn; return { listen() {} }; },
    rtc: { RTCPeerConnection: FakePeer, nonstandard: {
      RTCAudioSource: class { createTrack() { return { stop() {} }; } },
    } },
  };
  const entry = pathToFileURL(path);
  entry.searchParams.set("fixture", fixture);
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (context.parentURL === entry.href && (specifier === "node:http" || specifier === "@roamhq/wrtc")) {
        const value = "globalThis[" + JSON.stringify(fixture) + "]";
        const source = specifier === "node:http" ? "export const {createServer}=" + value
          : "export default " + value + ".rtc";
        return { shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(source) };
      }
      return next(specifier, context);
    },
  });
  const originalSocket = globalThis.WebSocket;
  globalThis.WebSocket = FakeSocket;
  try {
    await import(entry.href);
  } finally {
    hooks.deregister();
    delete globalThis[fixture];
    globalThis.WebSocket = originalSocket;
  }
  return {
    async negotiate(raw, signature) {
      globalThis.WebSocket = FakeSocket;
      try {
        const req = { method: "POST", url: "/scheduled", headers: { "x-vyva-call-signature": signature },
          async *[Symbol.asyncIterator]() { yield Buffer.from(raw); } };
        return await new Promise((resolve, reject) => {
          let status = 200;
          handler(req, { setHeader() {}, writeHead(code) { status = code; return this; },
            end(body) { resolve(new Response(body, { status })); } }).catch(reject);
        });
      } finally {
        globalThis.WebSocket = originalSocket;
      }
    },
    messages: () => socket.sent,
    stop: () => socket?.close(),
  };
}
