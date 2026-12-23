/* eslint-disable @typescript-eslint/no-explicit-any -- In-memory Drizzle query-builder mock; no production provider calls. */
import express from "express";
import request from "supertest";
import { getTableName } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ asset: {} as any, base: {} as any, contact: {} as any, inbound: null as any, optedOut: false, duplicate: false, raceDuplicate: false, reads: 0, tableName: null as any, insert: vi.fn(), update: vi.fn() }));
vi.mock("../db.js", () => {
  const db: any = {
    select: () => ({ from: (table: any) => ({ where: () => ({
      limit: async () => state.tableName(table) === "marketing_contacts" ? [state.contact] : [state.reads++ % 2 === 0 ? state.asset : state.base],
      for: async () => [state.asset],
      orderBy: () => ({ limit: async () => state.inbound ? [state.inbound] : [] }),
    }) }) }),
    insert: () => ({ values: (value: any) => { state.insert(value); return { returning: async () => [{ id: "log-1" }] }; } }),
    update: () => ({ set: (value: any) => { state.update(value); if (value.metadata?.manualWhatsappAttempt) state.asset.metadata = value.metadata; return { where: async () => [] }; } }),
    execute: async () => ({ rows: [{ blocked: state.optedOut, duplicate: state.duplicate }] }),
  };
  db.transaction = async (fn: any) => { if (state.raceDuplicate) state.duplicate = true; return fn(db); };
  return { db };
});
import { marketingWhatsappRouter } from "../routes/marketingWhatsapp.js";
import { normalizePhone, renderWelcome } from "../services/marketingWhatsapp.js";

const app = express();
app.use(express.json());
app.use((req, _res, next) => { req.user = { email: "admin@example.com", role: "admin" } as any; next(); });
app.use(marketingWhatsappRouter);
let templateStatus: string;
let templateBody: string;
let fetchMock: ReturnType<typeof vi.fn<(url: string, init?: any) => Promise<any>>>;
beforeEach(() => {
  state.tableName = getTableName; state.reads = 0; state.insert.mockClear(); state.update.mockClear();
  state.inbound=null;state.optedOut=false;state.duplicate=false;state.raceDuplicate=false;
  state.asset = { id: "draft", channel: "whatsapp", status: "draft", language: "fr", body: "Bonjour Pierre", metadata: { draftKind: "website_first_welcome", contactId: "contact", sourceTemplateId: "base" } };
  state.base = { title: "web_visit_first_welcome_b2c_fr", channel: "whatsapp", status: "draft", language: "fr", body: "Bonjour {{1}}", metadata: { metaWhatsappTemplate: { whatsappBusinessAccountId: "1154439700568227", phoneNumberId: "1415540394986232", templateId: "1234", templateName: "welcome", templateLanguage: "fr" } } };
  state.contact = { id: "contact", source: "website_leads", full_name: "Pierre Martin", phone_number: "+41 76 701 58 51", consent_status: "unknown" };
  templateStatus = "APPROVED"; templateBody = "Bonjour {{1}}";
  vi.stubEnv("META_VYVA_HEALTH_ACCESS_TOKEN", "test-token");
  vi.stubEnv("META_VYVA_HEALTH_SEND_ENABLED", "true");
  fetchMock = vi.fn(async (url: string, init: any) => ({ ok: true, json: async () => init?.method === "POST" ? { messages: [{ id: "wamid.test" }] } : url.includes("/message_templates") ? { data: [{ id: "1234", name: "welcome", language: "fr", status: templateStatus, components: [{ type: "BODY", text: templateBody }] }] } : { display_phone_number: "+34 856 63 41 76", verified_name: "VYVA health" } }));
  vi.stubGlobal("fetch", fetchMock);
});
const postCount = () => fetchMock.mock.calls.filter((call: any[]) => call[1]?.method === "POST").length;
describe("manual Meta WhatsApp review", () => {
  it("blocks the second website enquiry for the same recipient before contacting Meta", async () => {
    state.duplicate = true;
    const preview = await request(app).get("/draft/whatsapp-review");
    expect(preview.status).toBe(409);
    expect(preview.body.error).toContain("duplicate enquiry");
    expect(postCount()).toBe(0);
    expect(state.insert).not.toHaveBeenCalled();
  });
  it("rechecks the shared welcome claim in the transaction before another enquiry can send", async () => {
    const preview = await request(app).get("/draft/whatsapp-review");
    state.raceDuplicate = true;
    const result = await request(app).post("/draft/whatsapp-send").send({ reviewHash: preview.body.review.reviewHash, confirmSend: true, consentEvidence: "Permission verified by admin" });
    expect(result.status).toBe(409);
    expect(result.body.error).toContain("duplicate enquiry");
    expect(postCount()).toBe(0);
    expect(state.insert).not.toHaveBeenCalled();
  });
  it("shows original request context without turning data consent into WhatsApp permission", async () => {
    state.contact.metadata = { websiteLead: { created_at: "2026-12-20T18:49:06Z", consent_given: true, lead_context: { "Contact method": "phone" } } };
    const preview = await request(app).get("/draft/whatsapp-review");
    expect(preview.body.review.contactRequest).toMatchObject({ contactMethod: "phone", dataConsent: true });
    expect(postCount()).toBe(0);
    expect(state.update).not.toHaveBeenCalled();
  });
  it("keeps VYVA health sending disabled by default without any provider request or writes", async () => {
    vi.stubEnv("META_VYVA_HEALTH_SEND_ENABLED", "");
    const preview = await request(app).get("/draft/whatsapp-review");
    expect(preview.body.review.sender).toBe("+34856634176");
    expect(preview.body.review.senderName).toBe("VYVA health");
    expect(preview.body.review.sendReady).toBe(false);
    expect(preview.body.review.blockers.join(" ")).toContain("sending is disabled");
    expect((await request(app).post("/draft/whatsapp-send").send({})).status).toBe(409);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(state.insert).not.toHaveBeenCalled();
    expect(state.update).not.toHaveBeenCalled();
  });
  it("never falls back to the existing number's credentials", async () => {
    vi.stubEnv("META_VYVA_HEALTH_ACCESS_TOKEN", "");
    vi.stubEnv("META_WHATSAPP_ACCESS_TOKEN", "other-number-token");
    const preview = await request(app).get("/draft/whatsapp-review");
    expect(preview.body.review.sendReady).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("blocks a template mapped to the separate ElevenLabs WABA", async () => {
    state.base.metadata.metaWhatsappTemplate.whatsappBusinessAccountId = "1135360339384854";
    const response = await request(app).get("/draft/whatsapp-review");
    expect(response.body.review.sendReady).toBe(false);
    expect(postCount()).toBe(0);
  });
  it("preserves a definite Meta rejection, redacts credentials and blocks another attempt", async () => {
    const original = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url: string, init: any) => init?.method === "POST" ? { ok: false, status: 400, json: async () => ({ error: { code: 131042, message: "Payment issue", error_data: { details: "Payment method required test-token" } } }) } : original(url, init));
    const preview = await request(app).get("/draft/whatsapp-review");
    const payload = { reviewHash: preview.body.review.reviewHash, confirmSend: true, consentEvidence: "Permission verified by admin" };
    const result = await request(app).post("/draft/whatsapp-send").send(payload);
    expect(result.status).toBe(409);
    expect(result.body.error).toContain("131042");
    expect(result.body.error).toContain("Payment method required [redacted]");
    expect(state.update).toHaveBeenCalledWith(expect.objectContaining({ status: "manual_failed" }));
    await request(app).post("/draft/whatsapp-send").send(payload);
    expect(postCount()).toBe(1);
  });
  it("reviews without sending, queueing or changing the draft", async () => {
    const response = await request(app).get("/draft/whatsapp-review");
    expect(response.status).toBe(200); expect(response.body.review.sendReady).toBe(true); expect(response.body.review.recipient).toBe("+41767015851");
    expect(postCount()).toBe(0); expect(state.insert).not.toHaveBeenCalled(); expect(state.update).not.toHaveBeenCalled();
  });
  it("blocks missing credentials without contacting Meta", async () => {
    vi.stubEnv("META_VYVA_HEALTH_ACCESS_TOKEN", "");
    const response = await request(app).get("/draft/whatsapp-review");
    expect(response.status).toBe(200); expect(response.body.review.sendReady).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("blocks opt-outs from the receiving webhook before any provider request",async()=>{
    state.optedOut=true;
    expect((await request(app).get("/draft/whatsapp-review")).status).toBe(409);
    expect(fetchMock).not.toHaveBeenCalled();expect(state.insert).not.toHaveBeenCalled();
  });
  it.each(["PENDING", "PAUSED", "REJECTED"])("blocks %s templates", async status => {
    templateStatus = status; const response = await request(app).get("/draft/whatsapp-review"); expect(response.body.review.sendReady).toBe(false); expect(postCount()).toBe(0);
  });
  it("blocks copy changes and opt outs", async () => {
    templateBody = "Different {{1}}";
    expect((await request(app).get("/draft/whatsapp-review")).body.review.sendReady).toBe(false);
    state.contact.consent_status = "opted_out";
    expect((await request(app).get("/draft/whatsapp-review")).status).toBe(409); expect(postCount()).toBe(0);
  });
  it("requires explicit approval and permission evidence", async () => {
    expect((await request(app).post("/draft/whatsapp-send").send({})).status).toBe(400); expect(postCount()).toBe(0);
  });
  it("rejects stale reviews", async () => {
    expect((await request(app).post("/draft/whatsapp-send").send({ reviewHash: "a".repeat(64), confirmSend: true, consentEvidence: "Permission recorded in website enquiry" })).status).toBe(409); expect(postCount()).toBe(0);
  });
  it("sends once only after confirmation and blocks duplicate attempts", async () => {
    const preview = await request(app).get("/draft/whatsapp-review");
    const payload = { reviewHash: preview.body.review.reviewHash, confirmSend: true, consentEvidence: "Contact permission verified by admin" };
    const response = await request(app).post("/draft/whatsapp-send").send(payload);
    expect(response.status).toBe(200); expect(postCount()).toBe(1);
    expect(state.insert.mock.calls[0][0].status).toBe("manual_pending");
    const sent = JSON.parse((fetchMock.mock.calls.find((call: any[]) => call[1]?.method === "POST") as any)[1].body);
    expect(sent.to).toBe("41767015851"); expect(sent.template.components[0].parameters[0].text).toBe("Pierre");
    expect((await request(app).post("/draft/whatsapp-send").send(payload)).status).toBe(409); expect(postCount()).toBe(1);
  });
  it("does not retry after an uncertain Meta response", async () => {
    const preview = await request(app).get("/draft/whatsapp-review");
    fetchMock.mockImplementation(async (url: string, init: any) => { if (init?.method === "POST") throw new Error("timeout"); return { ok: true, json: async () => url.includes("/message_templates") ? { data: [{ id: "1234", name: "welcome", language: "fr", status: "APPROVED", components: [{ type: "BODY", text: "Bonjour {{1}}" }] }] } : { display_phone_number: "+34856634176", verified_name: "VYVA health" } }; });
    const payload = { reviewHash: preview.body.review.reviewHash, confirmSend: true, consentEvidence: "Contact permission verified by admin" };
    expect((await request(app).post("/draft/whatsapp-send").send(payload)).status).toBe(409);
    expect((await request(app).post("/draft/whatsapp-send").send(payload)).status).toBe(409); expect(postCount()).toBe(1);
  });
  it.each(["fr", "en", "es", "de", "pt"])("reviews a personalised %s follow-up without sending", async language => {
    state.asset.metadata.draftKind = "whatsapp_reply_followup";
    state.asset.language = language; state.base.language = language;
    state.base.design_json = { templateGroup: "web_visit_module_followup_b2c" };
    // No Meta mapping yet: show the saved copy, never offer sending.
    state.base.metadata = {};
    const response = await request(app).get("/draft/whatsapp-review");
    expect(response.status).toBe(200); expect(response.body.review.message).toBe("Bonjour Pierre");
    expect(response.body.review.sendReady).toBe(false); expect(response.body.review.language).toBe(language);
    expect(fetchMock).not.toHaveBeenCalled(); expect(state.insert).not.toHaveBeenCalled();
  });
  it("supports an approved mapped follow-up with the same manual confirmation", async () => {
    state.asset.metadata.draftKind = "whatsapp_reply_followup";
    state.base.design_json = { templateGroup: "web_visit_response_followup_b2c" };
    const preview = await request(app).get("/draft/whatsapp-review");
    expect(preview.body.review.sendReady).toBe(true); expect(postCount()).toBe(0);
    const response = await request(app).post("/draft/whatsapp-send").send({ reviewHash: preview.body.review.reviewHash, confirmSend: true, consentEvidence: "Permission verified by admin" });
    expect(response.status).toBe(200); expect(postCount()).toBe(1);
  });
  it("cannot send an unlinked follow-up even with a valid local review hash", async () => {
    state.asset.metadata.draftKind = "whatsapp_reply_followup";
    state.base.design_json = { templateGroup: "web_visit_module_followup_b2c" };
    state.base.metadata = {};
    const preview = await request(app).get("/draft/whatsapp-review");
    const response = await request(app).post("/draft/whatsapp-send").send({ reviewHash: preview.body.review.reviewHash, confirmSend: true, consentEvidence: "Permission verified by admin" });
    expect(response.status).toBe(409); expect(postCount()).toBe(0); expect(state.insert).not.toHaveBeenCalled();
  });
  it("rejects reusable templates, review items and mismatched languages", async () => {
    state.asset.metadata.draftKind = "base_template";
    expect((await request(app).get("/draft/whatsapp-review")).status).toBe(409);
    state.asset.metadata.draftKind = "website_first_welcome"; state.asset.status = "review";
    expect((await request(app).get("/draft/whatsapp-review")).status).toBe(409);
    state.asset.status = "draft"; state.asset.language = "es";
    expect((await request(app).get("/draft/whatsapp-review")).status).toBe(409);
    expect(postCount()).toBe(0);
  });
  it("reviews and manually sends a verified recent follow-up without submitting a template", async () => {
    const received = Math.floor(Date.now() / 1000) - 3600;
    state.asset.metadata = { ...state.asset.metadata, draftKind: "whatsapp_reply_followup", inboundProvider: "meta", webhookSignatureVerified: true, inboundMessageId: "wamid.inbound", senderPhoneNumberId: "1415540394986232", inboundReplyKey: "meta:1415540394986232:wamid.inbound", receivedAt: new Date(received * 1000).toISOString(), originalInboundText: "Les constantes vitales" }; state.inbound={ metadata: { ...state.asset.metadata } };
    state.base.design_json = { templateGroup: "web_visit_module_followup_b2c" }; state.base.metadata = {};
    vi.stubEnv("ELEVENLABS_API_KEY", "mock-only-key");
    fetchMock.mockImplementation(async (url: string, init: any) => ({ ok: true, json: async () => init?.method === "POST" ? { messages: [{ id: "wamid.mock" }] } : url.includes("api.elevenlabs.io") ? { conversation_id: "conv_test", metadata: { start_time_unix_secs: received, text_only: true, conversation_initiation_source: "whatsapp", whatsapp: { direction: "inbound", whatsapp_phone_number_id: "1415540394986232", whatsapp_user_id: "41767015851" } }, transcript: [{ role: "user", message: "Les constantes vitales", time_in_call_secs: 0 }] } : { display_phone_number: "+34856634176", verified_name: "VYVA health" } }));
    const preview = await request(app).get("/draft/whatsapp-review");
    expect(preview.body.review.sendReady).toBe(true); expect(preview.body.review.messageType).toBe("text"); expect(postCount()).toBe(0);
    const sent = await request(app).post("/draft/whatsapp-send").send({ reviewHash: preview.body.review.reviewHash, confirmSend: true, consentEvidence: "Permission verified by admin" });
    expect(sent.status).toBe(200); expect(postCount()).toBe(1);
    const payload = JSON.parse((fetchMock.mock.calls.find((call: any[]) => call[1]?.method === "POST") as any)[1].body);
    expect(payload).toMatchObject({ to: "41767015851", type: "text", text: { body: "Bonjour Pierre", preview_url: false } });
    expect(payload.template).toBeUndefined();
    expect(fetchMock.mock.calls.every(call=>!String(call[0]).includes("elevenlabs.io"))).toBe(true);
  });
  it("rechecks the reply window at send time and blocks expiry without a send job", async () => {
    const received = Math.floor(Date.now() / 1000) - 3600;
    let currentTime = Date.now(); const clock = vi.spyOn(Date, "now").mockImplementation(() => currentTime);
    try {
      state.asset.metadata = { ...state.asset.metadata, draftKind: "whatsapp_reply_followup", inboundProvider: "meta", webhookSignatureVerified: true, inboundMessageId: "wamid.inbound", senderPhoneNumberId: "1415540394986232", inboundReplyKey: "meta:1415540394986232:wamid.inbound", receivedAt: new Date(received * 1000).toISOString(), originalInboundText: "Les constantes vitales" }; state.inbound={ metadata: { ...state.asset.metadata } };
      state.base.design_json = { templateGroup: "web_visit_module_followup_b2c" }; state.base.metadata = {};
      vi.stubEnv("ELEVENLABS_API_KEY", "mock-only-key");
      fetchMock.mockImplementation(async (url: string) => ({ ok: true, json: async () => url.includes("api.elevenlabs.io") ? { conversation_id: "conv_test", metadata: { start_time_unix_secs: received, text_only: true, conversation_initiation_source: "whatsapp", whatsapp: { direction: "inbound", whatsapp_phone_number_id: "1415540394986232", whatsapp_user_id: "41767015851" } }, transcript: [{ role: "user", message: "Les constantes vitales", time_in_call_secs: 0 }] } : { display_phone_number: "+34856634176", verified_name: "VYVA health" } }));
      const preview = await request(app).get("/draft/whatsapp-review");
      expect(preview.body.review.sendReady).toBe(true);
      currentTime = received * 1000 + 86400000;
      expect((await request(app).post("/draft/whatsapp-send").send({ reviewHash: preview.body.review.reviewHash, confirmSend: true, consentEvidence: "Permission verified by admin" })).status).toBe(409);
      expect(postCount()).toBe(0); expect(state.insert).not.toHaveBeenCalled();
    } finally { clock.mockRestore(); }
  });
  it("validates international numbers and parameter content", () => {
    expect(normalizePhone("0771234567")).toBeNull();
    expect(() => renderWelcome("Hi {{2}}", "Pierre")).toThrow();
    expect(() => renderWelcome("Hi {{1}}", "{{2}}")).toThrow();
  });
});
