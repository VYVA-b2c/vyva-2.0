import { createHmac } from "node:crypto";
import express from "express";
import request from "supertest";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const database = vi.hoisted(() => ({ select: vi.fn(), update: vi.fn(), execute: vi.fn(), transaction: vi.fn() }));
vi.mock("../db.js", () => ({ db: database, pool: { query: vi.fn().mockResolvedValue({ rows: [] }) } }));
vi.mock("./vyvaHealthInbound.js", () => ({ healthContactOptedOut: vi.fn().mockResolvedValue(false), saveHealthInbound: vi.fn() }));
vi.mock("./vyvaHealthDelivery.js", () => ({ saveHealthDelivery: vi.fn() }));

import { recipientHash } from "../lib/scheduledRecipient.js";
import { postMarketCallingEvent } from "../routes/vyvaHealthPrivateCalling.js";
import { postScheduledLive } from "../routes/vyvaHealthScheduledLive.js";
import { postVyvaHealthWebhook } from "../routes/vyvaHealthWebhook.js";
import { healthContactOptedOut, saveHealthInbound } from "./vyvaHealthInbound.js";

const key = "fixture-live-relay-key-".repeat(3), phone = "+33600000001", occurrence = "a".repeat(64);
const recipient = recipientHash(key, phone);
const fr = { senderRoute: "france", senderAccountId: "123456", senderPhoneNumberId: "654321" };
const es = { senderRoute: "health227", senderAccountId: "1154439700568227", senderPhoneNumberId: "1415540394986232" };
const send = { type: "checkin", occurrence, phone, language: "fr", callMe: true, market: "FR", senderRoute: "france", parameters: ["Marie"] };
const original = (metadata = fr) => ({ purpose: "scheduled_console_checkin", provider: "wamid.checkin", sentAt: new Date(), metadata: { ...metadata, occurrence, callMe: true } });

const app = express();
app.post("/relay", express.raw({ type: "application/json" }), postScheduledLive);
app.post("/spain", express.raw({ type: "application/json" }), postVyvaHealthWebhook);
app.post("/market", express.raw({ type: "application/json" }), postMarketCallingEvent);

const relay = (payload: object, signer = key) => {
  const raw = JSON.stringify(payload), at = String(Date.now());
  return request(app).post("/relay").type("json").set("x-vyva-live-time", at)
    .set("x-vyva-live-signature", createHmac("sha256", signer).update(`scheduled-live-v1\n${at}\n${raw}`).digest("hex")).send(raw);
};
const webhook = (path: "/spain" | "/market", value: object, metadata = fr, secret = path === "/spain" ? "es-app" : "fr-app") => {
  const raw = JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: metadata.senderAccountId,
    changes: [{ field: "messages", value: { metadata: { phone_number_id: metadata.senderPhoneNumberId }, ...value } }] }] });
  return request(app).post(path).type("json").set("x-hub-signature-256", "sha256=" + createHmac("sha256", secret).update(raw).digest("hex")).send(raw);
};
const incoming = (value: object) => ({ messages: [{ id: "wamid.in", from: phone.slice(1), timestamp: String(Math.floor(Date.now() / 1000)), ...value }] });
const press = incoming({ type: "button", context: { id: "wamid.checkin" }, button: { text: "Appelez-moi", payload: "vyva_call_me" } });
const delivered = { statuses: [{ id: "wamid.checkin", recipient_id: phone.slice(1), timestamp: "1796825617", status: "delivered" }] };

/** Answers each lookup in turn, then finds nothing. */
function lookups(...rows: object[][]) {
  const limit = vi.fn(async () => rows.shift() ?? []);
  const where = () => ({ limit, orderBy: () => ({ limit }) });
  database.select.mockReturnValue({ from: () => ({ where }) });
  return limit;
}
let inserted: ReturnType<typeof vi.fn>, saved: ReturnType<typeof vi.fn>, graph: ReturnType<typeof vi.fn<typeof fetch>>;
function claims(prior: object[] = []) {
  database.transaction.mockImplementation(async (run: (tx: object) => unknown) => run({ execute: vi.fn(),
    select: () => ({ from: () => ({ where: () => ({ limit: async () => prior }) }) }), insert: () => ({ values: inserted }) }));
}
const calls = (host: string) => graph.mock.calls.filter(([url]) => new URL(String(url)).hostname === host);
const bodyOf = (call: Parameters<typeof fetch>) => JSON.parse(String(call[1]?.body));
const template = (change: object = {}) => ({ name: "vyva_checkin_call_v1", language: "fr", status: "APPROVED", category: "UTILITY",
  components: [{ type: "BODY" }, { type: "BUTTONS", buttons: [{ type: "QUICK_REPLY" }] }], ...change });

beforeEach(() => {
  for (const [name, value] of Object.entries({ BC_LIVE_RELAY_SECRET: key, VYVA_HEALTH_SCHEDULED_CALL_FORWARD_ENABLED: "1", VYVA_PRIVATE_CALL_ENABLED: "0",
    BC_WHATSAPP_MARKETS: '{"ES":"health227","FR":"france"}',
    BC_WHATSAPP_SENDERS: JSON.stringify({ france: { accountId: "123456", phoneId: "654321", tokenEnv: "META_FR_TOKEN", appSecretEnv: "META_FR_SECRET", verifyTokenEnv: "META_FR_VERIFY" } }),
    META_FR_TOKEN: "fr-token", META_FR_SECRET: "fr-app", META_FR_VERIFY: "fr-verify",
    META_VYVA_HEALTH_ACCESS_TOKEN: "es-token", META_VYVA_HEALTH_APP_SECRET: "es-app", META_VYVA_HEALTH_VERIFY_TOKEN: "es-verify" })) vi.stubEnv(name, value);
  inserted = vi.fn(() => ({ returning: async () => [{ id: "row" }] }));
  saved = vi.fn(() => ({ where: vi.fn().mockResolvedValue(undefined) }));
  database.update.mockReturnValue({ set: saved });
  graph = vi.fn<typeof fetch>(async raw => new URL(String(raw)).hostname === "console.vyva.life"
    ? new Response(null, { status: 200 }) : Response.json({ messages: [{ id: "wamid.checkin", message_status: "accepted" }] }));
  vi.stubGlobal("fetch", graph);
  lookups(); claims();
});
afterEach(() => { vi.clearAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it("is ready only when the country's own number has the right approved template", async () => {
  const ask = { type: "checkin_preflight", language: "fr", callMe: true, market: "FR" };
  const answer = (row: object) => graph.mockImplementation(async () => Response.json({ data: [row] }));
  answer(template());
  expect((await relay(ask)).body).toEqual({ ready: true, senderRoute: "france" });
  const url = new URL(String(graph.mock.calls[0][0]));
  expect(url.pathname).toBe("/v27.0/123456/message_templates");
  expect(graph.mock.calls[0][1]?.headers).toMatchObject({ authorization: "Bearer fr-token" });
  for (const change of [{ status: "PENDING" }, { category: "MARKETING" }, { language: "es" }, { components: [{ type: "BODY" }] }]) {
    answer(template(change));
    expect((await relay(ask)).status).toBe(503);
  }
  graph.mockClear();
  expect((await relay({ ...ask, market: "DE" })).status).toBe(503);
  expect((await relay({ ...ask, extra: 1 })).status).toBe(400);
  expect((await relay(ask, "wrong")).status).toBe(401);
  expect(graph).not.toHaveBeenCalled();
});

it("sends the check-in from the country's number with a Call me button, without storing the phone number", async () => {
  expect((await relay(send)).body).toEqual({ messages: [{ id: "wamid.checkin" }] });
  expect(String(graph.mock.calls[0][0])).toBe("https://graph.facebook.com/v27.0/654321/messages");
  expect(bodyOf(graph.mock.calls[0])).toEqual({ messaging_product: "whatsapp", to: "33600000001", type: "template",
    template: { name: "vyva_checkin_call_v1", language: { code: "fr" }, components: [
      { type: "body", parameters: [{ type: "text", text: "Marie" }] },
      { type: "button", sub_type: "quick_reply", index: "0", parameters: [{ type: "payload", payload: "vyva_call_me" }] }] } });
  expect(inserted).toHaveBeenCalledWith(expect.objectContaining({ recipient, status: "pending", metadata: expect.objectContaining({ occurrence, ...fr }) }));
  expect(JSON.stringify(inserted.mock.calls)).not.toMatch(/33600000001|Marie/);
  expect(saved).toHaveBeenCalledWith(expect.objectContaining({ status: "accepted", provider_message_id: "wamid.checkin" }));
  await relay({ ...send, callMe: false });
  expect(bodyOf(graph.mock.calls[1]).template).toMatchObject({ name: "vyva_checkin_v1", components: [{ type: "body" }] });
});

it("never sends the same check-in twice, to someone who opted out, or from another number", async () => {
  claims([{ status: "accepted", recipient, provider: "wamid.first" }]);
  expect((await relay(send)).body).toEqual({ messages: [{ id: "wamid.first" }] });
  for (const prior of [{ status: "pending", recipient, provider: null }, { status: "accepted", recipient: "someone-else", provider: "wamid.first" }]) {
    claims([prior]);
    expect((await relay(send)).status).toBe(409);
  }
  claims();
  expect((await relay({ ...send, senderRoute: "health227" })).status).toBe(403);
  vi.mocked(healthContactOptedOut).mockResolvedValueOnce(true);
  expect((await relay(send)).status).toBe(403);
  expect(graph).not.toHaveBeenCalled();
});

it("reports a refusal by Meta and leaves an unclear result unsent rather than repeating it", async () => {
  graph.mockImplementationOnce(async () => Response.json({ error: {} }, { status: 400 }));
  expect((await relay(send)).status).toBe(502);
  expect(saved).toHaveBeenCalledWith({ status: "failed" });
  saved.mockClear();
  graph.mockImplementationOnce(async () => { throw new Error("timeout"); });
  expect((await relay(send)).status).toBe(503);
  expect(saved).not.toHaveBeenCalled();
});

it("answers from the number that sent the check-in, even after the country moves to another", async () => {
  vi.stubEnv("BC_WHATSAPP_MARKETS", '{"FR":"health227"}');
  lookups([{ metadata: fr }]);
  const reply = { type: "checkin_reply", occurrence, phone, replyTo: "wamid.in", text: "Merci" };
  expect((await relay(reply)).status).toBe(200);
  expect(String(graph.mock.calls[0][0])).toContain("/654321/messages");
  expect(bodyOf(graph.mock.calls[0])).toEqual({ messaging_product: "whatsapp", to: "33600000001", type: "text", context: { message_id: "wamid.in" }, text: { body: "Merci" } });
  lookups();
  expect((await relay(reply)).status).toBe(403);
  expect(graph).toHaveBeenCalledTimes(1);
});

it.each([["/market", fr], ["/spain", es]] as const)("passes a Call me press on %s to the console, signed", async (path, metadata) => {
  lookups([original(metadata)]);
  expect((await webhook(path, press, metadata)).status).toBeLessThan(300);
  const [call] = calls("console.vyva.life"), headers = call[1]?.headers as Record<string, string>;
  expect(String(call[0])).toBe("https://console.vyva.life/api/whatsapp/check-in");
  expect(bodyOf(call)).toEqual({ type: "press", reference: "wamid.checkin", id: "wamid.in", from: phone });
  expect(headers["x-vyva-live-signature"]).toBe(createHmac("sha256", key).update(`checkin-inbound-v1\n${headers["x-vyva-live-time"]}\n${call[1]?.body}`).digest("hex"));
  expect(saveHealthInbound).not.toHaveBeenCalled();
});

it("links an unquoted answer to the latest check-in and an answer to our reply to its check-in", async () => {
  lookups([original()]);
  await webhook("/market", incoming({ type: "text", text: { body: "Tout va bien" } }));
  lookups([{ ...original(), purpose: "scheduled_console_checkin_reply", provider: "wamid.reply" }], [original()]);
  await webhook("/market", incoming({ type: "audio", context: { id: "wamid.reply" } }));
  expect(calls("console.vyva.life").map(bodyOf)).toEqual([
    { type: "reply", reference: "wamid.checkin", id: "wamid.in", from: phone, text: "Tout va bien" },
    { type: "reply", reference: "wamid.checkin", id: "wamid.in", from: phone, text: "[audio]" }]);
});

it("saves a stop request before telling the console, so no thank-you follows it", async () => {
  lookups([original(es)]);
  inserted.mockImplementation(() => { expect(calls("console.vyva.life")).toHaveLength(0); return { returning: async () => [] }; });
  await webhook("/spain", incoming({ type: "text", text: { body: "Stop, me he caído" } }), es);
  expect(inserted).toHaveBeenCalledWith(expect.objectContaining({ purpose: "scheduled_brain_coach_whatsapp_optout", recipient }));
  expect(bodyOf(calls("console.vyva.life")[0])).toMatchObject({ type: "reply", text: "Stop, me he caído" });
  expect(saveHealthInbound).toHaveBeenCalledTimes(1);
});

it("leaves other conversations, other numbers and unsigned messages alone", async () => {
  await webhook("/spain", incoming({ type: "text", text: { body: "Hola" } }), es);
  expect(saveHealthInbound).toHaveBeenCalledTimes(1);
  lookups([original(es)]);
  expect((await webhook("/market", press)).status).toBe(204);
  expect((await webhook("/market", press, fr, "wrong")).status).toBe(401);
  expect(graph).not.toHaveBeenCalled();
});

it("asks Meta to deliver again when the console is unavailable", async () => {
  lookups([original()]);
  graph.mockImplementation(async () => new Response(null, { status: 503 }));
  expect((await webhook("/market", press)).status).toBe(503);
});

it("passes delivery updates on, and waits when the check-in is still being saved", async () => {
  lookups([original()]);
  expect((await webhook("/market", delivered)).status).toBe(204);
  expect(bodyOf(calls("console.vyva.life")[0])).toEqual({ type: "status", reference: "wamid.checkin", status: "delivered" });
  lookups([], [original()]);
  expect((await webhook("/market", delivered)).status).toBe(503);
  graph.mockImplementation(async () => new Response(null, { status: 202 }));
  lookups([original()]);
  expect((await webhook("/market", delivered)).status).toBe(503);
  lookups([{ ...original(), sentAt: new Date(Date.now() - 120_000) }]);
  expect((await webhook("/market", delivered)).status).toBe(204);
});
