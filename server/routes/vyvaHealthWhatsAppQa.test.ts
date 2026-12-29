import express from "express";
import request from "supertest";
import { createHash, createHmac } from "node:crypto";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { afterEach, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ transaction: vi.fn(), update: vi.fn() }));
vi.mock("../db.js", () => ({ db }));
vi.mock("../services/vyvaHealthInbound.js", () => ({ assertHealthContactNotOptedOut: vi.fn() }));

import { postPrivateCallingControl } from "./vyvaHealthPrivateCallingControl.js";
import { postScheduledQa } from "./vyvaHealthScheduledQa.js";
import { privateCallMaximumAgeMs, probeQaStudio, qaInviteCanResend, qaInviteForCall, qaInviteLifetimeMs, qaPilotInviteAvailable, qaPracticeInviteAvailable, qaReplyWindowOpen } from "./vyvaHealthWhatsAppQa.js";

afterEach(() => {
  db.transaction.mockReset();
  db.update.mockReset();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("allows a new scheduled QA ticket for the same recipient and sends each ticket once", async () => {
  const key = "test-scheduled-qa-authentication".repeat(2);
  vi.stubEnv("VYVA_PRIVATE_CALL_QA_TOKEN", key);
  vi.stubEnv("VYVA_PRIVATE_CALL_TESTER", "15555550123");
  vi.stubEnv("META_VYVA_HEALTH_ACCESS_TOKEN", "test-meta");
  vi.stubEnv("VYVA_SCHEDULED_QA_DUE", new Date().toISOString());
  const priorTicket = "a".repeat(64), newTicket = "b".repeat(64);
  const digest = (ticket: string) => createHash("sha256").update(ticket).digest("hex");
  const receipts = new Set([digest(priorTicket)]);
  const dialect = new PgDialect();
  db.transaction.mockImplementation(async (run) => run({
    execute: async () => undefined,
    select: () => ({ from: () => ({ where: (scope: SQL) => ({ limit: async () => {
      const { params } = dialect.sqlToQuery(scope);
      expect(params.slice(0, 2)).toEqual(["scheduled_studio_brain_coach_qa", "+15555550123"]);
      return receipts.has(String(params[2])) ? [{ id: "existing" }] : [];
    } }) }) }),
    insert: () => ({ values: ({ metadata }: { metadata: { scheduledTicketHash: string } }) => ({
      returning: async () => { receipts.add(metadata.scheduledTicketHash); return [{ id: "created" }]; },
    }) }),
  }));
  db.update.mockReturnValue({ set: () => ({ where: async () => undefined }) });
  const graph = vi.fn(async () => Response.json({ messages: [{ id: "wamid.qa" }] }));
  vi.stubGlobal("fetch", graph);
  const app = express();
  app.post("/scheduled-qa", express.json(), postScheduledQa);
  const send = () => request(app).post("/scheduled-qa").set("Authorization", "Bearer " + key).send({ type: "invite" });
  vi.stubEnv("VYVA_SCHEDULED_QA_TICKET", priorTicket);
  expect((await send()).status).toBe(409);
  vi.stubEnv("VYVA_SCHEDULED_QA_TICKET", newTicket);
  expect((await send()).status).toBe(200);
  expect((await send()).status).toBe(409);
  expect(receipts.size).toBe(2);
  expect(graph).toHaveBeenCalledTimes(1);
});

it("limits the QA token to QA operations and rejects any other destination before network access", async () => {
  vi.stubEnv("VYVA_PRIVATE_CALL_QA_TOKEN", "qa-test-key");
  vi.stubEnv("VYVA_PRIVATE_CALL_OPERATOR_KEY", "old-test-key");
  vi.stubEnv("VYVA_PRIVATE_CALL_ENABLED", "1");
  vi.stubEnv("VYVA_PRIVATE_CALL_TESTER", "15555550123");
  vi.stubEnv("META_VYVA_HEALTH_ACCESS_TOKEN", "meta-test-key");
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);

  const app = express();
  app.post("/:action", express.json(), postPrivateCallingControl);
  expect((await request(app).post("/enable").set("Authorization", "Bearer qa-test-key")).status).toBe(401);
  expect((await request(app).post("/qa-invite").set("Authorization", "Bearer old-test-key")).status).toBe(401);
  const mismatch = await request(app).post("/qa-invite").set("Authorization", "Bearer qa-test-key")
    .send({ destination: "+15555550124" });
  expect(mismatch.status).toBe(403);
  expect(fetch).not.toHaveBeenCalled();
});

it("requires the media relay to confirm published Studio voice before sending an invite", async () => {
  vi.stubEnv("VYVA_PRIVATE_CALL_MEDIA_BRIDGE_URL", "https://5.222.107.190/private-call");
  vi.stubEnv("VYVA_PRIVATE_CALL_MEDIA_BRIDGE_SECRET", "test-media-key");
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ ready: true, perCallRehearsal: true, udpBridge: true }))
    .mockResolvedValueOnce(Response.json({ ready: true, voiceReady: true, udpBridge: true, studioEnvironment: "production", studioVersion: 4 }));
  vi.stubGlobal("fetch", fetch);
  await expect(probeQaStudio()).rejects.toThrow("qa_studio_voice_not_ready");
  await expect(probeQaStudio()).resolves.toMatchObject({ studioVersion: 4 });
});

it("keeps scheduled QA disabled without a current one-time permit", async () => {
  const key = "test-scheduled-qa-authentication".repeat(2);
  vi.stubEnv("VYVA_PRIVATE_CALL_QA_TOKEN", key);
  vi.stubEnv("VYVA_PRIVATE_CALL_TESTER", "15555550123");
  vi.stubEnv("META_VYVA_HEALTH_ACCESS_TOKEN", "test-meta");
  vi.stubEnv("VYVA_SCHEDULED_QA_TICKET", "a".repeat(64));
  vi.stubEnv("VYVA_SCHEDULED_QA_DUE", new Date(Date.now() - 96 * 60000).toISOString());
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const app = express();
  app.post("/scheduled-qa", express.json(), postScheduledQa);
  expect((await request(app).post("/scheduled-qa").set("Authorization", "Bearer " + key)
    .send({ type: "invite" })).status).toBe(401);
  vi.stubEnv("VYVA_SCHEDULED_QA_DUE", new Date(Date.now() + 180000).toISOString());
  expect((await request(app).post("/scheduled-qa").set("Authorization", "Bearer wrong")
    .send({ type: "invite" })).status).toBe(401);
  expect((await request(app).post("/scheduled-qa").set("Authorization", "Bearer " + key)
    .send({ type: "invite" })).status).toBe(409);
  expect(fetch).not.toHaveBeenCalled();
});

it("allows a signed readiness probe to inspect the exact Meta account without granting send access", async () => {
  const ticket = "a".repeat(64);
  vi.stubEnv("VYVA_PRIVATE_CALL_QA_TOKEN", "test-scheduled-qa-authentication".repeat(2));
  vi.stubEnv("VYVA_PRIVATE_CALL_TESTER", "15555550123");
  vi.stubEnv("META_VYVA_HEALTH_ACCESS_TOKEN", "test-meta");
  vi.stubEnv("VYVA_SCHEDULED_QA_TICKET", ticket);
  vi.stubEnv("VYVA_SCHEDULED_QA_DUE", new Date().toISOString());
  const graph = vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
    expect(init?.method).toBe("GET");
    const path = new URL(String(url)).pathname;
    if (path.endsWith("/1415540394986232/settings")) {
      return Response.json({ calling: { status: "ENABLED", call_icon_visibility: "DISABLE_ALL" } });
    }
    expect(path).toBe("/v27.0/1154439700568227/message_templates");
    return Response.json({ data: [{ name: "vyva_brain_coach_voice_v1", language: "en_GB",
      status: "APPROVED", category: "UTILITY" }] });
  });
  vi.stubGlobal("fetch", graph);
  const app = express();
  app.post("/scheduled-qa", express.json(), postScheduledQa);
  const stamp = String(Date.now());
  const signature = createHmac("sha256", ticket).update("scheduled-qa-readiness-v1:" + stamp).digest("hex");
  const send = (type: string) => request(app).post("/scheduled-qa").set("x-vyva-qa-time", stamp)
    .set("x-vyva-qa-readiness", signature).send({ type });
  expect((await send("preflight")).body).toEqual({ ready: true });
  expect((await send("invite")).status).toBe(401);
  expect((await send("call")).status).toBe(401);
  expect(graph).toHaveBeenCalledTimes(2);
});

it("uses call initiation time at the QA invitation boundaries", () => {
  const sentAt = 1_798_000_000_300;
  expect(qaInviteForCall(0, sentAt)).toBe("legacy");
  expect(qaInviteForCall(sentAt, sentAt - 1300)).toBe("legacy");
  expect(qaInviteForCall(sentAt, sentAt - 300)).toBe("valid");
  expect(qaInviteForCall(sentAt, sentAt + qaInviteLifetimeMs - 300)).toBe("valid");
  expect(qaInviteForCall(sentAt, sentAt + qaInviteLifetimeMs + 700)).toBe("expired");
});

it("allows just one resend after the original invite and webhook window end without a call", () => {
  const first = { status: "accepted", sentAt: new Date("2026-12-14T06:44:00Z") };
  const eligibleAt = first.sentAt.getTime() + qaInviteLifetimeMs + privateCallMaximumAgeMs;
  expect(qaInviteCanResend([first], false, eligibleAt - 1)).toBe(false);
  expect(qaInviteCanResend([first], false, eligibleAt)).toBe(true);
  expect(qaInviteCanResend([first], true, eligibleAt)).toBe(false);
  expect(qaInviteCanResend([{ status: "pending", sentAt: null }, first], false, eligibleAt)).toBe(false);
  expect(qaInviteCanResend([{ status: "pending", sentAt: null }], false, eligibleAt)).toBe(false);
  expect(qaInviteCanResend([], false, eligibleAt)).toBe(false);
});

it("allows a third attempt only for a newer verified reply with an open chat window", () => {
  const first = { status: "accepted", sentAt: new Date("2026-12-14T06:44:00Z") };
  const second = { status: "accepted", sentAt: new Date("2026-12-14T21:07:00Z") };
  const now = Date.parse("2026-12-14T21:30:00Z");
  const fresh = Date.parse("2026-12-14T21:12:52Z");
  expect(qaReplyWindowOpen(fresh, now)).toBe(true);
  expect(qaReplyWindowOpen(Date.parse("2026-12-09T19:45:58Z"), now)).toBe(false);
  expect(qaInviteCanResend([second, first], false, now, fresh)).toBe(true);
  expect(qaInviteCanResend([second, first], false, now, first.sentAt.getTime())).toBe(false);
  expect(qaInviteCanResend([second, first], false, now + 86_400_000, fresh)).toBe(false);
  expect(qaInviteCanResend([second, second, first], false, now, fresh)).toBe(false);
});

it("offers one separate practice invite without consuming an earlier call receipt", () => {
  const sentAt = new Date("2026-12-14T21:38:50Z");
  const replyAt = Date.parse("2026-12-14T21:12:52Z");
  const now = sentAt.getTime() + qaInviteLifetimeMs + privateCallMaximumAgeMs;
  const conversation = { status: "accepted", sentAt, metadata: {} };
  expect(qaPracticeInviteAvailable([conversation], replyAt, undefined, now)).toBe(true);
  expect(qaPracticeInviteAvailable([conversation], replyAt, undefined, now - 1)).toBe(false);
  expect(qaPracticeInviteAvailable([conversation], NaN, undefined, now)).toBe(false);
});

it("allows only one retry for an expired practice invite without a call", () => {
  const sentAt = new Date("2026-12-14T22:32:00Z");
  const replyAt = Date.parse("2026-12-14T21:12:52Z");
  const now = sentAt.getTime() + qaInviteLifetimeMs + privateCallMaximumAgeMs;
  const invite = { status: "accepted", sentAt, metadata: { qaPractice: true } };
  expect(qaPracticeInviteAvailable([invite], replyAt, undefined, now)).toBe(true);
  expect(qaPracticeInviteAvailable([invite], replyAt, { status: "failed", metadata: {} }, now)).toBe(false);
  expect(qaPracticeInviteAvailable([invite], replyAt, undefined, now - 1)).toBe(false);
  expect(qaPracticeInviteAvailable([invite, invite], replyAt, undefined, now)).toBe(false);
  expect(qaPracticeInviteAvailable([invite], replyAt, undefined, now + 86_400_000)).toBe(false);
  const pilotCall = { status: "accepted", metadata: { practiceEnabled: true } };
  expect(qaPracticeInviteAvailable([invite, invite], replyAt, pilotCall, now)).toBe(true);
  expect(qaPracticeInviteAvailable([invite, invite, invite], replyAt, pilotCall, now)).toBe(false);
  expect(qaPracticeInviteAvailable([invite, invite], replyAt, { ...pilotCall, metadata: { voicePractice: { scores: [] } } }, now)).toBe(false);
  const freshReply = sentAt.getTime() + 1_000;
  const unfinished = { ...pilotCall, metadata: { voicePractice: { scores: [0] } } };
  expect(qaPracticeInviteAvailable([invite, invite, invite], replyAt, unfinished, now)).toBe(false);
  expect(qaPracticeInviteAvailable([invite, invite, invite], freshReply, unfinished, now)).toBe(true);
  const finished = { ...pilotCall, metadata: { voicePractice: { scores: [0, 1] } } };
  expect(qaPracticeInviteAvailable([invite, invite, invite], freshReply, finished, now)).toBe(false);
});

it("allows a single campaign pilot after completed practice within the verified reply window", () => {
  const sentAt = new Date("2026-12-15T09:37:00Z");
  const invite = { status: "accepted", sentAt };
  const replyAt = sentAt.getTime() - 60_000;
  const eligibleAt = sentAt.getTime() + qaInviteLifetimeMs + privateCallMaximumAgeMs;
  expect(qaPilotInviteAvailable(invite, replyAt, true, false, eligibleAt)).toBe(true);
  expect(qaPilotInviteAvailable(invite, replyAt, true, false, eligibleAt - 1)).toBe(false);
  expect(qaPilotInviteAvailable(invite, replyAt, false, false, eligibleAt)).toBe(false);
  expect(qaPilotInviteAvailable(invite, replyAt, true, true, eligibleAt)).toBe(false);
  expect(qaPilotInviteAvailable(invite, replyAt, true, false, replyAt + 86_400_000)).toBe(false);
});
