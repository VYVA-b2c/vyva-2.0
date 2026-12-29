import { createHmac } from "node:crypto";
import express from "express";
import request from "supertest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

// Each select takes the next prepared answer, and its real conditions are kept for checking.
const state = vi.hoisted(() => ({ rows: [] as unknown[][], where: [] as unknown[], inserted: [] as Record<string, unknown>[], updated: [] as unknown[], optedOut: false }));
vi.mock("../db.js", () => {
  const limit = async () => state.rows.shift() ?? [];
  const db = {
    select: () => ({ from: () => ({ where: (condition: unknown) => { state.where.push(condition); return { limit, orderBy: () => ({ limit }) }; } }) }),
    insert: () => ({ values: (row: Record<string, unknown>) => { state.inserted.push(row); return { returning: async () => [{ id: "row" }] }; } }),
    update: () => ({ set: (row: unknown) => { state.updated.push(row); return { where: async () => undefined }; } }),
    execute: async () => ({ rows: [{ blocked: state.optedOut }] }),
    transaction: async (run: (tx: unknown) => unknown) => run(db),
  };
  return { db };
});
import { checkinTemplateReady, signCheckinEvent, stopsOneProgramme } from "../lib/checkinWhatsApp.js";
import { healthInboundMessages } from "../lib/vyvaHealthInbound.js";
import { forwardCheckinEvents } from "./vyvaHealthCheckinInbound.js";
import { postMarketCallingEvent } from "./vyvaHealthPrivateCalling.js";
import { postScheduledLive } from "./vyvaHealthScheduledLive.js";

const key = "test-live-whatsapp-key-".repeat(3);
const phone = "+15555550123";
const occurrence = "a".repeat(64);
const french = { senderRoute: "fr_sender", senderAccountId: "123456", senderPhoneNumberId: "654321" };
const hashed = createHmac("sha256", key).update("scheduled-destination-v1:" + phone).digest("hex");
const app = express();
app.post("/", express.raw({ type: "application/json" }), postScheduledLive);
app.post("/market", express.raw({ type: "application/json" }), postMarketCallingEvent);

beforeEach(() => {
  Object.assign(state, { rows: [], where: [], inserted: [], updated: [], optedOut: false });
  for (const [name, value] of Object.entries({
    BC_LIVE_RELAY_SECRET: key, VYVA_HEALTH_SCHEDULED_CALL_FORWARD_ENABLED: "1", VYVA_CHECKIN_WHATSAPP_ENABLED: "1",
    BC_WHATSAPP_MARKETS: JSON.stringify({ FR: "fr_sender" }),
    BC_WHATSAPP_SENDERS: JSON.stringify({ fr_sender: { accountId: "123456", phoneId: "654321", tokenEnv: "META_FR_TOKEN", appSecretEnv: "META_FR_SECRET", verifyTokenEnv: "META_FR_VERIFY" } }),
    META_FR_TOKEN: "fr-token", META_FR_SECRET: "fr-app", META_FR_VERIFY: "fr-verify",
  })) vi.stubEnv(name, value);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

function post(payload: object) {
  const raw = JSON.stringify(payload), at = String(Date.now());
  return request(app).post("/").type("json").set("x-vyva-live-time", at)
    .set("x-vyva-live-signature", createHmac("sha256", key).update("scheduled-live-v1\n" + at + "\n" + raw).digest("hex")).send(raw);
}
const template = (callMe: boolean, extra = {}) => ({ name: callMe ? "vyva_checkin_call_v1" : "vyva_checkin_v1", language: "fr", status: "APPROVED", category: "UTILITY",
  components: [{ type: "BODY", text: "Bonjour {{1}}, c'est VYVA." }, ...(callMe ? [{ type: "BUTTONS", buttons: [{ type: "QUICK_REPLY" }] }] : [])], ...extra });
function meta(callMe = true) {
  const graph = vi.fn<typeof fetch>().mockImplementation(async (_url, options) => options?.method === "POST"
    ? Response.json({ messages: [{ id: "wamid.sent", message_status: "accepted" }] }) : Response.json({ data: [template(callMe)] }));
  vi.stubGlobal("fetch", graph);
  return { graph, posts: () => graph.mock.calls.filter(call => call[1]?.method === "POST") };
}
const preflight = { type: "checkin_preflight", language: "fr", callMe: true, market: "FR" };
const checkin = { ...preflight, type: "checkin", occurrence, phone, senderRoute: "fr_sender", parameters: ["Marie"] };
const reply = { type: "checkin_reply", occurrence, phone, replyTo: "wamid.in", text: "Merci" };
const sentRow = { purpose: "scheduled_whatsapp_checkin", status: "accepted", recipient: hashed, provider: "wamid.sent", metadata: french };

it("sends nothing at all until check-ins are switched on", async () => {
  vi.stubEnv("VYVA_CHECKIN_WHATSAPP_ENABLED", "");
  const { graph } = meta();
  for (const body of [preflight, checkin, reply]) expect((await post(body)).status).toBe(503);
  expect(graph).not.toHaveBeenCalled();
  expect(state.inserted).toEqual([]);
});

it("uses the number of the country, and has no fallback for a country without one", async () => {
  const { graph, posts } = meta();
  expect((await post(preflight)).body).toEqual({ ready: true, senderRoute: "fr_sender" });
  expect(String(graph.mock.calls[0][0])).toContain("/123456/message_templates?name=vyva_checkin_call_v1");
  graph.mockClear();
  expect((await post({ ...preflight, market: "DE" })).status).toBe(503);
  expect((await post({ ...checkin, market: "DE" })).status).toBe(503);
  expect(graph).not.toHaveBeenCalled();
  expect((await post({ ...preflight, market: "DE", transitionalMarket: "FR" })).body).toMatchObject({ senderRoute: "fr_sender" });
  expect((await post({ ...checkin, senderRoute: "health227" })).status).toBe(403);
  expect((await post({ ...preflight, market: undefined })).status).toBe(400);
  expect(posts()).toEqual([]);
});

it("accepts only an approved template with one name and the expected button", () => {
  const wanted = { language: "fr", callMe: true };
  expect(checkinTemplateReady(template(true), wanted)).toBe(true);
  expect(checkinTemplateReady(template(false), { ...wanted, callMe: false })).toBe(true);
  for (const extra of [{ status: "PENDING" }, { category: "MARKETING" }, { language: "es" }, { name: "vyva_checkin_v1" },
    { components: [{ type: "BODY", text: "Bonjour {{1}} {{2}}" }, { type: "BUTTONS", buttons: [{ type: "QUICK_REPLY" }] }] },
    { components: [{ type: "BODY", text: "Bonjour {{1}}" }] }]) expect(checkinTemplateReady(template(true, extra), wanted)).toBe(false);
});

it("sends one check-in with the Call me button and stores no name or phone number", async () => {
  const { posts } = meta();
  expect((await post(checkin)).body).toEqual({ messages: [{ id: "wamid.sent" }] });
  expect(posts()).toHaveLength(1);
  expect(String(posts()[0][0])).toBe("https://graph.facebook.com/v27.0/654321/messages");
  expect(JSON.parse(String(posts()[0][1]?.body))).toEqual({ messaging_product: "whatsapp", to: "15555550123", type: "template",
    template: { name: "vyva_checkin_call_v1", language: { code: "fr" }, components: [
      { type: "body", parameters: [{ type: "text", text: "Marie" }] },
      { type: "button", sub_type: "quick_reply", index: "0", parameters: [{ type: "payload", payload: "vyva_call_me" }] },
    ] } });
  expect(state.inserted).toEqual([expect.objectContaining({ purpose: "scheduled_whatsapp_checkin", recipient: hashed, status: "pending", metadata: expect.objectContaining({ occurrence, ...french }) })]);
  expect(JSON.stringify(state.inserted)).not.toMatch(/Marie|15555550123/);
  expect(state.updated).toEqual([expect.objectContaining({ status: "accepted", provider_message_id: "wamid.sent" })]);
});

it("never sends the same check-in twice, including after a lost answer from Meta", async () => {
  const { graph } = meta();
  state.rows = [[sentRow]];
  expect((await post(checkin)).body).toEqual({ messages: [{ id: "wamid.sent" }] });
  state.rows = [[{ ...sentRow, status: "pending", provider: null }]];
  expect((await post(checkin)).status).toBe(409);
  state.rows = [[sentRow]];
  expect((await post({ ...checkin, phone: "+15555550124" })).status).toBe(403);
  expect(graph).not.toHaveBeenCalled();
  // Another request claimed it between the first look and the locked one.
  state.rows = [[], [], [{ ...sentRow, status: "pending", provider: null }]];
  expect((await post(checkin)).status).toBe(409);
  expect(graph.mock.calls.every(call => call[1]?.method === "GET")).toBe(true);
});

it("refuses check-ins and replies after an opt-out", async () => {
  const { posts } = meta();
  state.optedOut = true;
  expect((await post(checkin)).status).toBe(403);
  state.rows = [[sentRow]];
  expect((await post(reply)).status).toBe(403);
  expect(posts()).toEqual([]);
});

it("replies once from the original number even after its country moved to another number", async () => {
  vi.stubEnv("BC_WHATSAPP_MARKETS", JSON.stringify({ FR: "health227" }));
  const { posts } = meta();
  state.rows = [[sentRow]];
  expect((await post(reply)).status).toBe(200);
  expect(String(posts()[0][0])).toBe("https://graph.facebook.com/v27.0/654321/messages");
  expect(posts()[0][1]?.headers).toMatchObject({ authorization: "Bearer fr-token" });
  expect(JSON.parse(String(posts()[0][1]?.body))).toEqual({ messaging_product: "whatsapp", to: "15555550123", type: "text", text: { body: "Merci" } });
  state.rows = [[sentRow], [], [{ ...sentRow, provider: "wamid.first" }]];
  expect((await post(reply)).body).toEqual({ messages: [{ id: "wamid.first" }] });
  state.rows = [[]];
  expect((await post(reply)).status).toBe(403);
  state.rows = [[sentRow]];
  expect((await post({ ...reply, phone: "+15555550124" })).status).toBe(403);
  expect(posts()).toHaveLength(1);
});

const now = () => String(Math.floor(Date.now() / 1000));
const envelope = (value: object) => ({ object: "whatsapp_business_account", entry: [{ id: "123456", changes: [{ field: "messages", value: { metadata: { phone_number_id: "654321" }, ...value } }] }] });
const incoming = (extra: object) => envelope({ messages: [{ id: "wamid.in", from: phone.slice(1), timestamp: now(), ...extra }] });
const quoted = { context: { id: "wamid.sent" } };
const consoleApp = (status = 200) => vi.fn<typeof fetch>().mockImplementation(async () => new Response(null, { status }));
const events = (send: ReturnType<typeof consoleApp>) => send.mock.calls.map(call => JSON.parse(String(call[1]?.body)));

it("signs events exactly as the console reads them", async () => {
  // Fixed value produced by signCheckinEvent in the console.
  expect(signCheckinEvent("k".repeat(48), "1766500000000", '{"type":"status","reference":"wamid.a","status":"read"}')).toBe("bc786aebd536058af17bc0e8257c8415a4c57db9f64eebb61b71723cba8326f3");
  const send = consoleApp();
  state.rows = [[sentRow]];
  await forwardCheckinEvents(incoming({ type: "button", button: { payload: "vyva_call_me", text: "Appelez-moi" }, ...quoted }), "fr-app", new Set(), send);
  const [url, options] = send.mock.calls[0], headers = options?.headers as Record<string, string>;
  expect(url).toBe("https://console.vyva.life/api/whatsapp/check-in");
  expect(headers["x-vyva-live-signature"]).toBe(signCheckinEvent(key, headers["x-vyva-live-time"], String(options?.body)));
  expect(events(send)).toEqual([{ type: "press", reference: "wamid.sent", id: "wamid.in", from: phone }]);
});

it("passes on answers even while sending is off, and claims them from the marketing inbox", async () => {
  vi.stubEnv("VYVA_CHECKIN_WHATSAPP_ENABLED", "");
  const send = consoleApp(), handled = new Set<string>();
  state.rows = [[sentRow]];
  await forwardCheckinEvents(incoming({ type: "text", text: { body: "OK" }, ...quoted }), "fr-app", handled, send);
  state.rows = [[{ purpose: "scheduled_whatsapp_checkin", provider: "wamid.sent" }]];
  await forwardCheckinEvents(incoming({ id: "wamid.in2", type: "text", text: { body: "Je suis tombée" } }), "fr-app", handled, send);
  expect(events(send)).toEqual([{ type: "reply", reference: "wamid.sent", id: "wamid.in", from: phone, text: "OK" },
    { type: "reply", reference: "wamid.sent", id: "wamid.in2", from: phone, text: "Je suis tombée" }]);
  expect([...handled]).toEqual(["wamid.in", "wamid.in2"]);
  const { sql, params } = new PgDialect().sqlToQuery(state.where[1] as SQL);
  expect(params).toEqual(expect.arrayContaining([hashed, phone, "654321"]));
  expect(sql).toContain('"created_at" >=');
});

it("links an answer that quotes our automatic reply to its check-in, and describes a voice note", async () => {
  const send = consoleApp();
  state.rows = [[{ ...sentRow, purpose: "scheduled_whatsapp_checkin_reply", provider: "wamid.auto", metadata: { ...french, occurrence } }], [sentRow]];
  await forwardCheckinEvents(incoming({ type: "audio", context: { id: "wamid.auto" } }), "fr-app", new Set(), send);
  expect(events(send)).toEqual([{ type: "reply", reference: "wamid.sent", id: "wamid.in", from: phone, text: "[audio]" }]);
  expect(new PgDialect().sqlToQuery(state.where[1] as SQL).params).toContain(occurrence);
});

it("records a refusal by Meta, and does not try that check-in again", async () => {
  vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockImplementation(async (_url, options) => options?.method === "POST"
    ? Response.json({ error: {} }, { status: 400 }) : Response.json({ data: [template(true)] })));
  expect((await post(checkin)).status).toBe(502);
  expect(state.updated).toEqual([{ status: "failed" }]);
  state.rows = [[{ ...sentRow, status: "failed", provider: null }]];
  expect((await post(checkin)).status).toBe(409);
});

it("leaves other conversations, senders and apps alone", async () => {
  const send = consoleApp(), handled = new Set<string>(), text = { type: "text", text: { body: "OK" } };
  state.rows = [[{ purpose: "scheduled_studio_brain_coach", provider: "wamid.brain" }]];
  await forwardCheckinEvents(incoming(text), "fr-app", handled, send);
  state.rows = [[{ ...sentRow, recipient: "someone else" }]];
  await forwardCheckinEvents(incoming({ ...text, ...quoted }), "fr-app", handled, send);
  state.rows = [[{ ...sentRow, metadata: { senderRoute: "other" } }]];
  await forwardCheckinEvents(incoming({ ...text, ...quoted }), "fr-app", handled, send);
  state.rows = [[sentRow]];
  await forwardCheckinEvents(incoming({ ...text, ...quoted }), "wrong-app", handled, send);
  await forwardCheckinEvents(incoming(text), "fr-app", new Set(["wamid.in"]), send);
  expect(send).not.toHaveBeenCalled();
  expect(handled.size).toBe(0);
});

it("saves STOP before telling the console and leaves it for the existing opt-out record", async () => {
  const handled = new Set<string>();
  const send = vi.fn<typeof fetch>().mockImplementation(async () => {
    expect(state.inserted).toEqual([expect.objectContaining({ purpose: "scheduled_brain_coach_whatsapp_optout", recipient: hashed })]);
    return new Response(null, { status: 202 });
  });
  state.rows = [[sentRow]];
  await forwardCheckinEvents(incoming({ type: "text", text: { body: "STOP" }, ...quoted }), "fr-app", handled, send);
  expect(send).toHaveBeenCalledTimes(1);
  expect(handled.size).toBe(0);
});

it("ends only the named programme when STOP WELLNESS answers a check-in", async () => {
  const answer = (body: string) => incoming({ type: "text", text: { body }, ...quoted });
  // Wellness already acted on it.
  const send = consoleApp();
  state.rows = [[sentRow]];
  await forwardCheckinEvents(answer("STOP WELLNESS"), "fr-app", new Set(["wamid.in"]), send);
  expect(send).not.toHaveBeenCalled();
  // Wellness is switched off here, so a person must see the request.
  const handled = new Set<string>();
  state.rows = [[sentRow]];
  await forwardCheckinEvents(answer("Stop  bien-être."), "fr-app", handled, send);
  expect(events(send)).toEqual([expect.objectContaining({ type: "reply", text: "Stop  bien-être." })]);
  expect([...handled]).toEqual(["wamid.in"]);
  expect(state.inserted).toEqual([]);
  // STOP VYVA is handled elsewhere too, but still ends check-ins.
  state.rows = [[sentRow]];
  await forwardCheckinEvents(answer("STOP VYVA"), "fr-app", new Set(["wamid.in"]), send);
  expect(state.inserted).toHaveLength(1);
  for (const text of ["STOP BRAIN", "stop brain coach", "STOP MED", "Arrêter med.", "Stopp Wohlbefinden", "parar bem-estar"]) expect(stopsOneProgramme(text)).toBe(true);
  for (const text of ["STOP", "STOP VYVA", "Stop wellness, I fell", "stop med, I feel sick", "stop everything"]) expect(stopsOneProgramme(text)).toBe(false);
});

it("keeps Wellness and Call me button payloads readable", () => {
  for (const payload of ["wellness:call:1", "brain:1", "weekly:1", "vyva_call_me"])
    expect(healthInboundMessages(incoming({ type: "button", button: { payload } }), "654321", "123456")[0].payload).toBe(payload);
  expect(healthInboundMessages(incoming({ type: "button", button: { payload: "vyva_call_me2" } }), "654321", "123456")[0].payload).toBeUndefined();
});

it("reports delivery, and asks Meta to repeat what the console has not confirmed", async () => {
  const status = (timestamp = now()) => envelope({ statuses: [{ id: "wamid.sent", recipient_id: phone.slice(1), timestamp, status: "delivered" }] });
  const run = (payload: object, code: number) => { state.rows = [[sentRow]]; const send = consoleApp(code); return { send, done: forwardCheckinEvents(payload, "fr-app", new Set(), send) }; };
  const delivered = run(status(), 200);
  await delivered.done;
  expect(events(delivered.send)).toEqual([{ type: "status", reference: "wamid.sent", status: "delivered" }]);
  await expect(run(status(), 503).done).rejects.toThrow();
  await expect(run(status(), 202).done).rejects.toThrow("not recorded yet");
  await run(status(String(Number(now()) - 600)), 202).done;
  state.rows = [[], [{ ...sentRow, status: "pending", provider: null }]];
  await expect(forwardCheckinEvents(status(), "fr-app", new Set(), consoleApp())).rejects.toThrow("still being saved");
  state.rows = [[], []];
  await forwardCheckinEvents(status(), "fr-app", new Set(), consoleApp());
});

it("connects the market webhook, only after Meta's signature is verified", async () => {
  const send = consoleApp();
  vi.stubGlobal("fetch", send);
  const raw = JSON.stringify(incoming({ type: "button", button: { payload: "vyva_call_me" }, ...quoted }));
  const hook = (secret: string) => request(app).post("/market").type("json").set("x-hub-signature-256", "sha256=" + createHmac("sha256", secret).update(raw).digest("hex")).send(raw);
  expect((await hook("wrong")).status).toBe(401);
  expect(send).not.toHaveBeenCalled();
  state.rows = [[sentRow]];
  expect((await hook("fr-app")).status).toBe(204);
  expect(events(send)).toEqual([{ type: "press", reference: "wamid.sent", id: "wamid.in", from: phone }]);
});
