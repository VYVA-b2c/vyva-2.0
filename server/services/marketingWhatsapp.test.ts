import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { verifyWhatsappReplyWindow } from "./marketingWhatsapp.js";

const now = Date.parse("2026-12-06T12:00:00Z");
const received = now - 3600000;
function fixture() {
  return {
    conversation_id: "conv_test",
    metadata: { start_time_unix_secs: received / 1000, conversation_initiation_source: "whatsapp", text_only: true, whatsapp: { direction: "inbound", whatsapp_phone_number_id: "1415540394986232", whatsapp_user_id: "41767015851" } },
    transcript: [{ role: "agent", message: "Hello", time_in_call_secs: 0 }, { role: "user", message: "Les constantes vitales", time_in_call_secs: 0 }],
  };
}
const provenance = () => ({ conversationId: "conv_test", transcriptIndex: 1, inboundReplyKey: "conv_test:1", receivedAt: new Date(received).toISOString(), originalInboundText: "Les constantes vitales" });
let conversation: ReturnType<typeof fixture>;
let provider: ReturnType<typeof vi.fn>;
beforeEach(() => {
  conversation = fixture();
  vi.stubEnv("ELEVENLABS_API_KEY", "mock-only-key");
  provider = vi.fn(async (_url: string, _init?: RequestInit) => ({ ok: true, json: async () => conversation }));
  vi.stubGlobal("fetch", provider);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("verified WhatsApp reply window", () => {
  it("uses only a read-only conversation request and verifies the user turn", async () => {
    expect(await verifyWhatsappReplyWindow(provenance(), "+41767015851", now)).toBe(new Date(received + 86400000).toISOString());
    expect(provider).toHaveBeenCalledOnce();
    expect(provider.mock.calls[0][0]).toBe("https://api.elevenlabs.io/v1/convai/conversations/conv_test");
    expect(provider.mock.calls[0][1].method).toBeUndefined();
  });
  it.each(["caller", "sender", "direction", "source", "textOnly", "role", "message", "time"])("blocks invalid %s evidence", async field => {
    if (field === "caller") conversation.metadata.whatsapp.whatsapp_user_id = "34600000000";
    if (field === "sender") conversation.metadata.whatsapp.whatsapp_phone_number_id = "different";
    if (field === "direction") conversation.metadata.whatsapp.direction = "outbound";
    if (field === "source") conversation.metadata.conversation_initiation_source = "web";
    if (field === "textOnly") conversation.metadata.text_only = false;
    if (field === "role") conversation.transcript[1].role = "agent";
    if (field === "message") conversation.transcript[1].message = "different";
    if (field === "time") conversation.transcript[1].time_in_call_secs = NaN;
    await expect(verifyWhatsappReplyWindow(provenance(), "+41767015851", now)).rejects.toThrow();
  });
  it("rejects expired, near-expiry and future timestamps", async () => {
    await expect(verifyWhatsappReplyWindow(provenance(), "+41767015851", received + 86400000)).rejects.toThrow(/closed/);
    await expect(verifyWhatsappReplyWindow(provenance(), "+41767015851", received + 86400000 - 30000)).rejects.toThrow(/closed/);
    await expect(verifyWhatsappReplyWindow(provenance(), "+41767015851", received - 1000)).rejects.toThrow();
  });
  it("rejects invented provenance and missing access without a provider request", async () => {
    await expect(verifyWhatsappReplyWindow({ ...provenance(), inboundReplyKey: "wrong" }, "+41767015851", now)).rejects.toThrow();
    vi.stubEnv("ELEVENLABS_API_KEY", "");
    await expect(verifyWhatsappReplyWindow(provenance(), "+41767015851", now)).rejects.toThrow();
    expect(provider).not.toHaveBeenCalled();
  });
  it("fails closed if the mirror is unavailable", async () => {
    provider.mockResolvedValue({ ok: false });
    await expect(verifyWhatsappReplyWindow(provenance(), "+41767015851", now)).rejects.toThrow(/could not be verified/);
  });
  it("blocks an older draft when a newer user reply exists", async () => {
    conversation.transcript.push({ role: "user", message: "STOP", time_in_call_secs: 1 });
    await expect(verifyWhatsappReplyWindow(provenance(), "+41767015851", now)).rejects.toThrow(/newer reply/);
  });
});
