import { createHmac } from "node:crypto";
import { PgDialect } from "drizzle-orm/pg-core";
import express from "express";
import request from "supertest";
import { afterEach, expect, it, vi } from "vitest";

const database = vi.hoisted(() => ({ select: vi.fn(), update: vi.fn(), execute: vi.fn(), transaction: vi.fn() }));
vi.mock("../db.js", () => ({ db: database }));
import { postScheduledLive, scheduledInviteBody } from "./vyvaHealthScheduledLive.js";

const key = "test-live-whatsapp-key-".repeat(3);
const stamp = () => String(Date.now());
const app = express();
app.post("/", express.raw({ type: "application/json" }), postScheduledLive);
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function post(payload: Record<string, unknown>, at = stamp(), signer = key) {
  const raw = JSON.stringify(payload);
  const signature = createHmac("sha256", signer).update("scheduled-live-v1\n" + at + "\n" + raw).digest("hex");
  return request(app).post("/").type("application/json").set("x-vyva-live-signature", signature)
    .set("x-vyva-live-time", at).send(raw);
}

it("keeps live Graph credentials on the relay and checks readiness on the fixed VYVA Health assets", async () => {
  vi.stubEnv("BC_LIVE_RELAY_SECRET", key);
  vi.stubEnv("VYVA_HEALTH_SCHEDULED_CALL_FORWARD_ENABLED", "1");
  vi.stubEnv("META_VYVA_HEALTH_ACCESS_TOKEN", "test-provider-key");
  const graph = vi.fn<typeof fetch>().mockImplementation(async (raw, options) => {
    expect(options?.method).toBe("GET");
    const url = new URL(String(raw));
    if (url.pathname === "/v27.0/1415540394986232/settings")
      return Response.json({ calling: { status: "ENABLED", call_icon_visibility: "DISABLE_ALL" } });
    expect(url.pathname).toBe("/v27.0/1154439700568227/message_templates");
    expect(url.searchParams.get("name")).toBe("vyva_brain_coach_voice_v1");
    expect(url.searchParams.get("language")).toBe('["en_GB"]');
    return Response.json({ data: [{ name: "vyva_brain_coach_voice_v1", language: "en_GB", status: "APPROVED", category: "UTILITY" }] });
  });
  vi.stubGlobal("fetch", graph);
  const input = { type: "preflight", template: { mode: "voice", language: "en_GB" } };
  expect((await post(input, stamp(), "wrong")).status).toBe(401);
  expect((await post(input, String(Date.now() - 31000))).status).toBe(401);
  expect((await post({ ...input, account: "wrong" })).status).toBe(400);
  expect(graph).not.toHaveBeenCalled();
  expect((await post(input)).body).toEqual({ ready: true });
  expect(graph).toHaveBeenCalledTimes(2);
});

it("builds separate invite payloads and binds each call button to its own ticket", () => {
  const base = { type: "invite" as const, occurrence: "0".repeat(64), template: { mode: "dual" as const, language: "en_GB" as const } };
  const a = scheduledInviteBody({ ...base, phone: "+12025550123", touch: "1".repeat(64), voice: "2".repeat(64) });
  const b = scheduledInviteBody({ ...base, phone: "+12025550124", touch: "3".repeat(64), voice: "4".repeat(64) });
  expect(a?.to).toBe("12025550123");
  expect(b?.to).toBe("12025550124");
  expect(a?.template.components[1]).toMatchObject({ index: "1", parameters: [{ ttl_minutes: 60 }, { payload: "bc1_" + "2".repeat(64) }] });
  expect(b?.template.components[1]).toMatchObject({ index: "1", parameters: [{ ttl_minutes: 60 }, { payload: "bc1_" + "4".repeat(64) }] });
  expect(scheduledInviteBody({ ...base, phone: "+12025550123", touch: "1".repeat(64) })).toBeNull();
});

it("terminates only the claimed scheduled call using its receipt, and acknowledges retries", async () => {
  vi.stubEnv("BC_LIVE_RELAY_SECRET", key);
  vi.stubEnv("VYVA_HEALTH_SCHEDULED_CALL_FORWARD_ENABLED", "1");
  vi.stubEnv("META_VYVA_HEALTH_ACCESS_TOKEN", "test-provider-key");
  const limit = vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: "receipt", metadata: {} }])
    .mockResolvedValueOnce([{ id: "receipt", metadata: { callTerminatedAt: "now" } }]);
  database.select.mockReturnValue({ from: () => ({ where: () => ({ limit }) }) });
  const save = vi.fn().mockResolvedValue(undefined);
  database.update.mockReturnValue({ set: () => ({ where: save }) });
  const graph = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ success: true }));
  vi.stubGlobal("fetch", graph);
  const payload = { type: "call_end", voiceHash: "a".repeat(64), callId: "wacid.fixture" };
  expect((await post(payload, stamp(), "wrong")).status).toBe(401);
  expect((await post(payload)).status).toBe(403);
  expect(graph).not.toHaveBeenCalled();
  expect((await post(payload)).body).toEqual({ success: true });
  expect(graph).toHaveBeenCalledTimes(1);
  expect(String(graph.mock.calls[0][0])).toBe("https://graph.facebook.com/v27.0/1415540394986232/calls");
  expect(JSON.parse(String(graph.mock.calls[0][1]?.body))).toEqual({ messaging_product: "whatsapp", call_id: "wacid.fixture", action: "terminate" });
  expect(save).toHaveBeenCalledTimes(1);
  expect((await post(payload)).body).toEqual({ success: true });
  expect(graph).toHaveBeenCalledTimes(1);
});

function marketFixture() {
  vi.stubEnv("BC_LIVE_RELAY_SECRET", key);
  vi.stubEnv("VYVA_HEALTH_SCHEDULED_CALL_FORWARD_ENABLED", "1");
  vi.stubEnv("BC_WHATSAPP_MARKETS", JSON.stringify({ ES: "health227", FR: "fr_sender" }));
  vi.stubEnv("BC_WHATSAPP_SENDERS", JSON.stringify({ fr_sender: { accountId: "123456", phoneId: "654321", tokenEnv: "META_FR_TOKEN", appSecretEnv: "META_FR_SECRET", verifyTokenEnv: "META_FR_VERIFY", voiceTemplate: "vyva_brain_coach_voice_fr_v2" } }));
  vi.stubEnv("META_FR_TOKEN", "fixture-fr-token");
  vi.stubEnv("META_FR_SECRET", "fixture-fr-app");
  vi.stubEnv("META_FR_VERIFY", "fixture-fr-verify");
  vi.stubEnv("META_VYVA_HEALTH_ACCESS_TOKEN", "fixture-es-token");
  vi.stubEnv("META_VYVA_HEALTH_APP_SECRET", "fixture-es-app");
  vi.stubEnv("META_VYVA_HEALTH_VERIFY_TOKEN", "fixture-es-verify");
}

it("selects a sender by market, checks its own templates and never implicitly falls back", async () => {
  marketFixture();
  const graph = vi.fn<typeof fetch>().mockImplementation(async (raw, options) => {
    const url = new URL(String(raw));
    const path = url.pathname;
    if (path === "/v27.0/654321/settings") return Response.json({ calling: { status: "ENABLED", call_icon_visibility: "DISABLE_ALL" } });
    expect(path).toBe("/v27.0/123456/message_templates");
    expect(options?.headers).toMatchObject({ authorization: "Bearer fixture-fr-token" });
    expect(url.searchParams.get("name")).toBe("vyva_brain_coach_voice_fr_v2");
    expect(url.searchParams.get("language")).toBe('["de"]');
    return Response.json({ data: [{ name: "vyva_brain_coach_voice_fr_v2", language: "de", status: "APPROVED", category: "UTILITY" }] });
  });
  vi.stubGlobal("fetch", graph);
  const preflight = { type: "preflight", template: { mode: "voice", language: "de" } };
  expect((await post({ ...preflight, market: "FR", transitionalMarket: "ES" })).body).toMatchObject({ senderRoute: "fr_sender" });
  const unavailable = await post({ ...preflight, market: "DE" });
  expect(unavailable.status).toBe(503);
  expect(unavailable.headers["x-vyva-relay-error-code"]).toBe("sender_unavailable");
  expect((await post({ type: "route", market: "ES" })).body).toMatchObject({ senderRoute: "health227" });
  expect(graph).toHaveBeenCalledTimes(2);
});

it("preflights DRK-only renewed consent without sending and honors a later stop", async () => {
  marketFixture();
  const drk = "workspace_drk_workspace_fixture";
  const phone = "+12025550123";
  const renewedAt = new Date(Date.now() - 60000);
  let stoppedAgain = false;
  let frenchConsentEnds = 0;
  database.execute.mockImplementation(async query => {
    const parsed = new PgDialect().sqlToQuery(query);
    return { rows: [{ blocked: !parsed.params.includes(renewedAt.toISOString()) || stoppedAgain }] };
  });
  database.select.mockImplementation(() => ({ from: () => ({ where: condition => {
    const { params } = new PgDialect().sqlToQuery(condition);
    return {
      orderBy: () => ({ limit: async () => {
        const healthConsent = params.includes("1415540394986232");
        const frenchConsent = params.includes("654321") &&
          condition && new PgDialect().sqlToQuery(condition).sql.includes("scheduled_brain_coach_session") &&
          params.some(value => typeof value === "number" && value < frenchConsentEnds);
        return params.includes(drk) && (healthConsent || frenchConsent) ? [{ createdAt: renewedAt }] : [];
      } }),
      limit: async () => [],
    };
  } }) }));
  const graph = vi.fn<typeof fetch>().mockImplementation(async (raw, options) => {
    expect(options?.method).toBe("GET");
    const url = new URL(String(raw));
    if (url.pathname.endsWith("/settings"))
      return Response.json({ calling: { status: "ENABLED", call_icon_visibility: "DISABLE_ALL" } });
    return Response.json({ data: [{ name: "vyva_brain_coach_dual_v1", language: "en_GB", status: "APPROVED", category: "UTILITY" }] });
  });
  vi.stubGlobal("fetch", graph);
  const input = { type: "preflight", template: { mode: "dual", language: "en_GB" },
    market: "DE", transitionalMarket: "ES", phone, workspaceId: drk };
  const refused = await post({ ...input, workspaceId: "workspace_other_fixture" });
  expect(refused.body).toEqual({ code: "recipient_opted_out" });
  expect(refused.headers["x-vyva-relay-error-code"]).toBe("recipient_opted_out");
  expect(graph).not.toHaveBeenCalled();
  const ready = await post(input);
  expect(ready.status, ready.text).toBe(200);
  expect(ready.body).toEqual({ ready: true, senderRoute: "health227" });
  expect(graph).toHaveBeenCalledTimes(2);
  stoppedAgain = true;
  expect((await post(input)).body).toEqual({ code: "recipient_opted_out" });
  expect(graph).toHaveBeenCalledTimes(2);
  stoppedAgain = false;
  const french = { ...input, market: "FR", transitionalMarket: undefined };
  expect((await post(french)).body).toEqual({ code: "recipient_opted_out" });
  frenchConsentEnds = Date.now() + 60000;
  expect((await post({ ...french, workspaceId: "workspace_other_fixture" })).body).toEqual({ code: "recipient_opted_out" });
  expect((await post(french)).body).toEqual({ ready: true, senderRoute: "fr_sender" });
  expect(graph.mock.calls.slice(-2).every(([, options]) =>
    (options?.headers as Record<string,string>).authorization === "Bearer fixture-fr-token")).toBe(true);
  frenchConsentEnds = Date.now() - 1;
  expect((await post(french)).body).toEqual({ code: "recipient_opted_out" });
  expect(graph).toHaveBeenCalledTimes(4);
});

it("uses the sender pinned to the original invite for hangup even after its market is reassigned", async () => {
  marketFixture();
  vi.stubEnv("BC_WHATSAPP_MARKETS", JSON.stringify({ ES: "health227", FR: "health227" }));
  const limit = vi.fn().mockResolvedValue([{ id: "receipt", metadata: { senderRoute: "fr_sender", senderAccountId: "123456", senderPhoneNumberId: "654321" } }]);
  database.select.mockReturnValue({ from: () => ({ where: () => ({ limit }) }) });
  database.update.mockReturnValue({ set: () => ({ where: vi.fn().mockResolvedValue(undefined) }) });
  const graph = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ success: true }));
  vi.stubGlobal("fetch", graph);
  expect((await post({ type: "call_end", voiceHash: "a".repeat(64), callId: "wacid.fixture" })).body).toEqual({ success: true });
  expect(String(graph.mock.calls[0][0])).toBe("https://graph.facebook.com/v27.0/654321/calls");
  expect(graph.mock.calls[0][1]?.headers).toMatchObject({ authorization: "Bearer fixture-fr-token" });
});


it("sends exactly once through the market sender and commits the sender with the invite", async () => {
  marketFixture();
  database.execute.mockResolvedValue({ rows: [{ blocked: false }] });
  database.select.mockReturnValue({ from: () => ({ where: () => ({ limit: vi.fn().mockResolvedValue([]) }) }) });
  const save = vi.fn().mockResolvedValue(undefined);
  database.update.mockReturnValue({ set: () => ({ where: save }) });
  const values = vi.fn().mockReturnValue({ returning: vi.fn().mockResolvedValue([{ id: "receipt" }]) });
  database.transaction.mockImplementation(async fn => fn({ execute: vi.fn(), select: database.select, insert: () => ({ values }) }));
  const graph = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ messages: [{ id: "wamid.fixture", message_status: "accepted" }] }));
  vi.stubGlobal("fetch", graph);
  const payload = { type: "invite", market: "FR", senderRoute: "fr_sender", occurrence: "a".repeat(64), phone: "+15555550123", template: { mode: "voice", language: "en_GB" }, voice: "b".repeat(64) };
  const mismatched = await post({ ...payload, senderRoute: "health227" });
  expect(mismatched.status).toBe(503);
  expect(mismatched.headers["x-vyva-relay-error-code"]).toBe("sender_route_mismatch");
  expect(graph).not.toHaveBeenCalled();
  expect((await post(payload)).status).toBe(200);
  expect(String(graph.mock.calls[0][0])).toBe("https://graph.facebook.com/v27.0/654321/messages");
  expect(graph.mock.calls[0][1]?.headers).toMatchObject({ authorization: "Bearer fixture-fr-token" });
  expect(JSON.parse(String(graph.mock.calls[0][1]?.body)).template).toMatchObject({ name: "vyva_brain_coach_voice_fr_v2", language: { code: "en_GB" } });
  expect(values).toHaveBeenCalledWith(expect.objectContaining({ metadata: expect.objectContaining({ senderRoute: "fr_sender", senderAccountId: "123456", senderPhoneNumberId: "654321", senderMarket: "FR" }) }));
  expect(graph).toHaveBeenCalledTimes(1);
});

it("preflights all five progress report languages without sending or switching markets", async () => {
  marketFixture();
  const graph = vi.fn<typeof fetch>().mockImplementation(async (raw, options) => {
    const url = new URL(String(raw));
    expect(url.pathname).toBe("/v27.0/123456/message_templates");
    expect(options?.method).toBe("GET");
    expect(url.searchParams.get("name")).toBe("vyva_brain_coach_progress_v1");
    return Response.json({ data: [{ name: "vyva_brain_coach_progress_v1",
      language: JSON.parse(url.searchParams.get("language")!)[0], status: "APPROVED", category: "UTILITY" }] });
  });
  vi.stubGlobal("fetch", graph);
  for (const language of ["en_GB", "de", "es", "fr", "pt_PT"])
    expect((await post({ type: "report_preflight", market: "FR", language })).body).toMatchObject({ senderRoute: "fr_sender", ready: true });
  expect((await post({ type: "report_preflight", market: "DE", language: "de" })).status).toBe(503);
  expect(graph).toHaveBeenCalledTimes(5);
});

it("negotiates the compact report button only for the approved private report URL", async () => {
  marketFixture();
  database.execute.mockResolvedValue({ rows: [{ blocked: false }] });
  database.select.mockReturnValue({ from: () => ({ where: () => ({ limit: vi.fn().mockResolvedValue([]) }) }) });
  database.update.mockReturnValue({ set: () => ({ where: vi.fn().mockResolvedValue(undefined) }) });
  const values = vi.fn().mockReturnValue({ returning: vi.fn().mockResolvedValue([{ id: "receipt" }]) });
  database.transaction.mockImplementation(async fn => fn({ execute: vi.fn(), select: () => ({ from: () => ({ where: () => ({ limit: vi.fn().mockResolvedValue([]) }) }) }), insert: () => ({ values }) }));
  let url = "https://unrelated.example/{{1}}";
  const token = "b".repeat(64);
  const graph = vi.fn<typeof fetch>().mockImplementation(async (raw, options) => {
    if (options?.method === "GET") {
      const name = new URL(String(raw)).searchParams.get("name");
      return Response.json({ data: [{ name, language: "fr", status: "APPROVED", category: "UTILITY",
        components: [{ type: "BUTTONS", buttons: [{ type: "URL", url }] }] }] });
    }
    expect(JSON.parse(String(options?.body)).template).toEqual({ name: "vyva_brain_coach_progress_v2", language: { code: "fr" }, components: [
      { type: "body", parameters: [{ type: "text", text: "8" }] },
      { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: token }] },
    ] });
    return Response.json({ messages: [{ id: "wamid.compact", message_status: "accepted" }] });
  });
  vi.stubGlobal("fetch", graph);
  const preview = { type: "report_preflight", market: "FR", language: "fr", summary: true };
  expect((await post(preview)).body).toEqual({ ready: true, senderRoute: "fr_sender" });
  url = "https://console.vyva.life/member/brain-coach/report#{{1}}";
  expect((await post(preview)).body).toEqual({ ready: true, senderRoute: "fr_sender", reportFormat: "summary" });
  const payload = { type: "report", market: "FR", senderRoute: "fr_sender", occurrence: "a".repeat(64),
    phone: "+15555550123", language: "fr", parameters: ["8", "2", "1", "private link"], reportFormat: "summary", reportLinkToken: token };
  expect((await post({...payload, reportLinkToken: "bad"})).status).toBe(400);
  expect((await post(payload)).status).toBe(200);
  expect(graph.mock.calls.filter(call => call[1]?.method === "POST")).toHaveLength(1);
  expect(JSON.stringify(values.mock.calls)).not.toContain(token);
});

it("uses the approved market report template and reconciles an accepted report without a duplicate send", async () => {
  marketFixture();
  database.execute.mockResolvedValue({ rows: [{ blocked: false }] });
  database.select.mockReturnValue({ from: () => ({ where: () => ({ limit: vi.fn().mockResolvedValue([]) }) }) });
  database.update.mockReturnValue({ set: () => ({ where: vi.fn().mockResolvedValue(undefined) }) });
  const values = vi.fn().mockReturnValue({ returning: vi.fn().mockResolvedValue([{ id: "receipt" }]) });
  let prior: unknown[] = [];
  database.transaction.mockImplementation(async fn => fn({ execute: vi.fn(),
    select: () => ({ from: () => ({ where: () => ({ limit: vi.fn().mockResolvedValue(prior) }) }) }),
    insert: () => ({ values }) }));
  let approved = false;
  const graph = vi.fn<typeof fetch>().mockImplementation(async (raw, options) => {
    if (options?.method === "GET") return Response.json({ data: [{ name: "vyva_brain_coach_progress_v1", language: "fr",
      status: approved ? "APPROVED" : "PENDING", category: "UTILITY" }] });
    expect(String(raw)).toBe("https://graph.facebook.com/v27.0/654321/messages");
    expect(JSON.parse(String(options?.body)).template).toMatchObject({ name: "vyva_brain_coach_progress_v1",
      language: { code: "fr" }, components: [{ type: "body", parameters: [
        { type: "text", text: "8" }, { type: "text", text: "8/9" }, { type: "text", text: "67% → 89%" }, { type: "text", text: "Continuez à pratiquer." },
      ] }] });
    return Response.json({ messages: [{ id: "wamid.report", message_status: "accepted" }] });
  });
  vi.stubGlobal("fetch", graph);
  const payload = { type: "report", market: "FR", senderRoute: "fr_sender", occurrence: "a".repeat(64),
    phone: "+15555550123", language: "fr", parameters: ["8", "8/9", "67% → 89%", "Continuez à pratiquer."] };
  expect((await post(payload)).status).toBe(503);
  expect(values).not.toHaveBeenCalled();
  approved = true;
  expect((await post(payload)).status).toBe(200);
  expect(values).toHaveBeenCalledTimes(1);
  prior = [{ status: "accepted", recipient: createHmac("sha256", key).update("scheduled-destination-v1:" + payload.phone).digest("hex"),
    provider: "wamid.report", metadata: { senderRoute: "fr_sender", senderAccountId: "123456", senderPhoneNumberId: "654321" } }];
  database.select.mockReturnValue({ from: () => ({ where: () => ({ limit: vi.fn().mockResolvedValue(prior) }) }) });
  // Receipt recovery must not depend on either Graph readiness or a template remaining approved.
  approved = false;
  const before = graph.mock.calls.length;
  expect((await post(payload)).body).toEqual({ messages: [{ id: "wamid.report" }] });
  expect((await post({ type: "report_preflight", market: "FR", language: "fr", occurrence: payload.occurrence, phone: payload.phone })).body)
    .toEqual({ ready: true, senderRoute: "fr_sender", acceptedId: "wamid.report" });
  expect(graph.mock.calls.length).toBe(before);
  expect((await post({ ...payload, phone: "+15555550124" })).status).toBe(403);
  expect(graph.mock.calls.filter(call => call[1]?.method === "POST")).toHaveLength(1);
  expect(values).toHaveBeenCalledTimes(1);
  expect((await post({ ...payload, parameters: ["8", "8/9", "x\ny", "Continuez."] })).status).toBe(400);
});

it("classifies relay database-pool exhaustion without exposing private error details or submitting an invite", async () => {
  marketFixture();
  const privateValue = "private-fixture-detail";
  database.execute.mockRejectedValueOnce(new Error("EMAXCONNSESSION " + privateValue));
  const graph = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", graph);
  const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    const response = await post({ type: "invite", market: "FR", senderRoute: "fr_sender",
      occurrence: "a".repeat(64), phone: "+15555550123", template: { mode: "voice", language: "en_GB" }, voice: "b".repeat(64) });
    expect(response.status).toBe(503);
    expect(response.headers["x-vyva-relay-error-code"]).toBe("database_pool_exhausted");
    expect(graph).not.toHaveBeenCalled();
    expect(JSON.stringify(warning.mock.calls)).not.toContain(privateValue);
    expect(JSON.stringify(warning.mock.calls)).not.toContain("15555550123");
  } finally { warning.mockRestore(); }
});

it("fails closed for an invalid dedicated transaction URL before any provider request", async () => {
  vi.stubEnv("BC_LIVE_RELAY_SECRET", key);
  vi.stubEnv("VYVA_HEALTH_SCHEDULED_CALL_FORWARD_ENABLED", "1");
  vi.stubEnv("DATABASE_URL", "postgresql://postgres.fixture:fake@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=require");
  vi.stubEnv("BC_RELAY_TRANSACTION_DATABASE_URL", "postgresql://postgres.fixture:fake@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=require");
  const graph = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", graph);
  const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    const response = await post({ type: "preflight", template: { mode: "voice", language: "en_GB" } });
    expect(response.status).toBe(503);
    expect(response.headers["x-vyva-relay-error-code"]).toBe("relay_database_selection_failed");
    expect(graph).not.toHaveBeenCalled();
    expect(JSON.stringify(warning.mock.calls)).not.toContain("fake");
  } finally { warning.mockRestore(); }
});
