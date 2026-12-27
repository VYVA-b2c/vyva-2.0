import express from "express";
import request from "supertest";
import { createHmac } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";

const { saveHealthInbound, saveHealthDelivery, query } = vi.hoisted(() => ({
  saveHealthInbound: vi.fn(),
  saveHealthDelivery: vi.fn(),
  query: vi.fn(),
}));
vi.mock("../db.js", () => ({ db: { transaction: vi.fn() }, pool: { query } }));
vi.mock("../services/vyvaHealthInbound.js", () => ({ saveHealthInbound }));
vi.mock("../services/vyvaHealthDelivery.js", () => ({ saveHealthDelivery }));

import { postVyvaHealthWebhook } from "./vyvaHealthWebhook.js";

const app = express();
app.post("/hook", express.raw({ type: "application/json" }), postVyvaHealthWebhook);
afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

it("preserves signed incoming messages and receipts while the private call relay is disabled", async () => {
  vi.stubEnv("META_VYVA_HEALTH_APP_SECRET", "test-secret");
  vi.stubEnv("VYVA_PRIVATE_CALL_ENABLED", "0");
  const metadata = { phone_number_id: "1415540394986232" };
  const raw = JSON.stringify({ object: "whatsapp_business_account", entry: [{
    id: "1154439700568227", changes: [
      { field: "calls", value: { metadata, calls: [] } },
      { field: "messages", value: { metadata, messages: [{
        id: "wamid.example", from: "15555550123", timestamp: "1796825617", type: "text", text: { body: "hello" },
      }], statuses: [{ id: "wamid.sent", recipient_id: "15555550123", timestamp: "1796825617", status: "delivered" }] } },
    ],
  }] });
  await request(app).post("/hook").type("json").send(raw).expect(401);
  expect(saveHealthInbound).not.toHaveBeenCalled();
  const signature = createHmac("sha256", "test-secret").update(raw).digest("hex");
  await request(app).post("/hook").type("json").set("x-hub-signature-256", `sha256=${signature}`)
    .send(raw).expect(200, { ok: true, received: 1, statuses: 1 });
  expect(saveHealthInbound).toHaveBeenCalledWith(expect.objectContaining({ id: "wamid.example", text: "hello" }));
  expect(saveHealthDelivery).toHaveBeenCalledWith(expect.objectContaining({ id: "wamid.sent", status: "delivered" }));
});


it("applies a Dual delivery receipt only after validating the webhook signature", async () => {
  vi.stubEnv("META_VYVA_HEALTH_APP_SECRET", "test-secret");
  vi.stubEnv("VYVA_HEALTH_SCHEDULED_CALL_FORWARD_ENABLED", "1");
  vi.stubEnv("BC_LIVE_RELAY_SECRET", "f".repeat(48));
  vi.stubEnv("VYVA_PRIVATE_CALL_ENABLED", "0");
  query.mockResolvedValue({ rows: [{}] });
  const playId = "22222222-2222-4222-8222-222222222222";
  const raw = JSON.stringify({ object: "whatsapp_business_account", entry: [{
    id: "1154439700568227", changes: [{ field: "messages", value: {
      metadata: { phone_number_id: "1415540394986232" },
      statuses: [{ id: "wamid.report", recipient_id: "15555550123", timestamp: "1796825617", status: "delivered",
        biz_opaque_callback_data: "brain-dual:" + playId }],
    } }],
  }] });
  await request(app).post("/hook").type("json").send(raw).expect(401);
  expect(query).not.toHaveBeenCalled();
  const signature = createHmac("sha256", "test-secret").update(raw).digest("hex");
  await request(app).post("/hook").type("json").set("x-hub-signature-256", `sha256=${signature}`).send(raw).expect(200);
  expect(query).toHaveBeenCalledTimes(1);
  const [, args] = query.mock.calls[0];
  expect(args.slice(0, 4)).toEqual([playId, "vyva_demo_brain_play_v1", "wamid.report", "1415540394986232"]);
  expect(JSON.parse(args[5])).toMatchObject({ state: "delivered" });
});
