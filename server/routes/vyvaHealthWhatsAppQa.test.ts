import express from "express";
import request from "supertest";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("../db.js", () => ({ db: {} }));
vi.mock("../services/vyvaHealthInbound.js", () => ({ assertHealthContactNotOptedOut: vi.fn() }));

import { postPrivateCallingControl } from "./vyvaHealthPrivateCallingControl.js";
import { probeQaStudio, qaInviteForCall, qaInviteLifetimeMs } from "./vyvaHealthWhatsAppQa.js";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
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

it("uses call initiation time at the QA invitation boundaries", () => {
  const sentAt = 1_798_000_000_300;
  expect(qaInviteForCall(0, sentAt)).toBe("legacy");
  expect(qaInviteForCall(sentAt, sentAt - 1300)).toBe("legacy");
  expect(qaInviteForCall(sentAt, sentAt - 300)).toBe("valid");
  expect(qaInviteForCall(sentAt, sentAt + qaInviteLifetimeMs - 300)).toBe("valid");
  expect(qaInviteForCall(sentAt, sentAt + qaInviteLifetimeMs + 700)).toBe("expired");
});
