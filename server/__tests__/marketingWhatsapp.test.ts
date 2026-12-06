/* eslint-disable @typescript-eslint/no-explicit-any -- In-memory Drizzle query-builder mock; no production provider calls. */
import express from "express";
import request from "supertest";
import { getTableName } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ asset: {} as any, base: {} as any, contact: {} as any, reads: 0, tableName: null as any, insert: vi.fn(), update: vi.fn() }));
vi.mock("../db.js", () => {
  const db: any = {
    select: () => ({ from: (table: any) => ({ where: () => ({
      limit: async () => state.tableName(table) === "marketing_contacts" ? [state.contact] : [state.reads++ % 2 === 0 ? state.asset : state.base],
      for: async () => [state.asset],
    }) }) }),
    insert: () => ({ values: (value: any) => { state.insert(value); return { returning: async () => [{ id: "log-1" }] }; } }),
    update: () => ({ set: (value: any) => { state.update(value); if (value.metadata?.manualWhatsappAttempt) state.asset.metadata = value.metadata; return { where: async () => [] }; } }),
    execute: async () => [],
  };
  db.transaction = async (fn: any) => fn(db);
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
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  state.tableName = getTableName; state.reads = 0; state.insert.mockClear(); state.update.mockClear();
  state.asset = { id: "draft", channel: "whatsapp", status: "draft", language: "fr", body: "Bonjour Pierre", metadata: { draftKind: "website_first_welcome", contactId: "contact", sourceTemplateId: "base" } };
  state.base = { title: "web_visit_first_welcome_b2c_fr", channel: "whatsapp", status: "draft", language: "fr", body: "Bonjour {{1}}", metadata: { metaWhatsappTemplate: { whatsappBusinessAccountId: "1135360339384854", phoneNumberId: "1471614236036859", templateId: "1234", templateName: "welcome", templateLanguage: "fr" } } };
  state.contact = { id: "contact", source: "website_leads", full_name: "Pierre Martin", phone_number: "+41 76 701 58 51", consent_status: "unknown" };
  templateStatus = "APPROVED"; templateBody = "Bonjour {{1}}";
  vi.stubEnv("META_WHATSAPP_ACCESS_TOKEN", "test-token");
  fetchMock = vi.fn(async (url: string, init: any) => ({ ok: true, json: async () => init?.method === "POST" ? { messages: [{ id: "wamid.test" }] } : url.includes("/message_templates") ? { data: [{ id: "1234", name: "welcome", language: "fr", status: templateStatus, components: [{ type: "BODY", text: templateBody }] }] } : { display_phone_number: "+34 608 47 17 13", verified_name: "CasaMia" } }));
  vi.stubGlobal("fetch", fetchMock);
});
const postCount = () => fetchMock.mock.calls.filter((call: any[]) => call[1]?.method === "POST").length;
describe("manual Meta WhatsApp review", () => {
  it("reviews without sending, queueing or changing the draft", async () => {
    const response = await request(app).get("/draft/whatsapp-review");
    expect(response.status).toBe(200); expect(response.body.review.sendReady).toBe(true); expect(response.body.review.recipient).toBe("+41767015851");
    expect(postCount()).toBe(0); expect(state.insert).not.toHaveBeenCalled(); expect(state.update).not.toHaveBeenCalled();
  });
  it("blocks missing credentials without contacting Meta", async () => {
    vi.stubEnv("META_WHATSAPP_ACCESS_TOKEN", "");
    const response = await request(app).get("/draft/whatsapp-review");
    expect(response.status).toBe(200); expect(response.body.review.sendReady).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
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
    fetchMock.mockImplementation(async (url: string, init: any) => { if (init?.method === "POST") throw new Error("timeout"); return { ok: true, json: async () => url.includes("/message_templates") ? { data: [{ id: "1234", name: "welcome", language: "fr", status: "APPROVED", components: [{ type: "BODY", text: "Bonjour {{1}}" }] }] } : { display_phone_number: "+34608471713", verified_name: "CasaMia" } }; });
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
  it("validates international numbers and parameter content", () => {
    expect(normalizePhone("0771234567")).toBeNull();
    expect(() => renderWelcome("Hi {{2}}", "Pierre")).toThrow();
    expect(() => renderWelcome("Hi {{1}}", "{{2}}")).toThrow();
  });
});
