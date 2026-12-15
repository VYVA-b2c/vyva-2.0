import { createHmac } from "node:crypto";
import express from "express";
import request from "supertest";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("../db.js", () => ({ db: {} }));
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
