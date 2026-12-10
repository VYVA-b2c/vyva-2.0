import express from "express";
import request from "supertest";
import { createHmac } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
vi.mock("../db.js", () => ({ db: { transaction: vi.fn() } }));
import { getPrivateCallingChallenge, postPrivateCallingEvent, privateInboundOffers } from "./vyvaHealthPrivateCalling.js";

const app = express();
app.get("/hook", getPrivateCallingChallenge);
app.post("/hook", express.raw({ type: "application/json" }), postPrivateCallingEvent);
afterEach(() => vi.unstubAllEnvs());

const now = 1_798_000_000_000;
const tester = "15555550123";
const incoming = { id: "wacid.fixture", from: tester, event: "connect", timestamp: String(now / 1000),
  session: { sdp_type: "offer", sdp: "v=0\r\n" } };
const envelope = (calls: unknown[], field = "calls", account = "1154439700568227", phone = "1415540394986232") =>
  ({ object: "whatsapp_business_account", entry: [{ id: account, changes: [{ field, value: { metadata: { phone_number_id: phone }, calls } }] }] });

it("admits one fresh, inbound test call for the exact number and deduplicates the same delivery batch", () => {
  const offers = privateInboundOffers(envelope([incoming, incoming, { ...incoming, id: "wacid.other", from: "15555550124" },
    { ...incoming, id: "wacid.old", timestamp: String(now / 1000 - 60) },
    { ...incoming, id: "wacid.outbound", direction: "BUSINESS_INITIATED" }]), tester, now);
  expect([...offers.keys()]).toEqual(["wacid.fixture"]);
});

it("ignores ordinary messages and events for other assets", () => {
  expect(privateInboundOffers(envelope([incoming], "messages"), tester, now).size).toBe(0);
  expect(privateInboundOffers(envelope([incoming], "calls", "12345"), tester, now).size).toBe(0);
  expect(privateInboundOffers(envelope([incoming], "calls", undefined, "6789"), tester, now).size).toBe(0);
});

it("verifies only the configured Meta challenge", async () => {
  vi.stubEnv("META_VYVA_HEALTH_VERIFY_TOKEN", "test-verification");
  expect((await request(app).get("/hook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=12345")).status).toBe(403);
  expect((await request(app).get("/hook?hub.mode=subscribe&hub.verify_token=test-verification&hub.challenge=12345")).text).toBe("12345");
});

it("fails closed when the pilot is disabled and rejects unverified payloads", async () => {
  vi.stubEnv("META_VYVA_HEALTH_APP_SECRET", "meta-test-secret");
  vi.stubEnv("VYVA_PRIVATE_CALL_ENABLED", "0");
  const raw = JSON.stringify(envelope([incoming]));
  expect((await request(app).post("/hook").type("json").send(raw)).status).toBe(401);
  const signature = createHmac("sha256", "meta-test-secret").update(raw).digest("hex");
  expect((await request(app).post("/hook").type("json").set("x-hub-signature-256", `sha256=${signature}`).send(raw)).status).toBe(503);
});
