// @vitest-environment node
import express from "express";
import request from "supertest";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { activityRateLimit } from "../server/lib/activityRateLimit.js";

beforeEach(() => {
  vi.stubEnv("VERCEL", "1");
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  try {
    expect(console.error).not.toHaveBeenCalled();
  } finally {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  }
});

function fixture(limit = 1) {
  const app = express();
  app.get("/profile", activityRateLimit(limit), (_, res) => res.sendStatus(204));
  app.post("/confirm", activityRateLimit(limit), (_, res) => res.sendStatus(204));
  return request(app);
}

it("isolates clients under Vercel and ignores both generic forwarding headers", async () => {
  const client = fixture();
  const hit = (edge: string, claimed: string) => client.get("/profile")
    .set("Forwarded", "for=" + claimed).set("X-Forwarded-For", claimed)
    .set("X-Vercel-Forwarded-For", edge);
  await hit("192.0.2.1", "198.51.100.1").expect(204);
  await hit("192.0.2.1", "198.51.100.2").expect(429);
  await hit("192.0.2.2", "198.51.100.1").expect(204);
  await client.post("/confirm").set("X-Vercel-Forwarded-For", "192.0.2.1").expect(204);
});

it("uses the socket outside Vercel even when forwarding headers are supplied", async () => {
  vi.stubEnv("VERCEL", undefined);
  const client = fixture();
  for (const n of [1, 2]) {
    const ip = "192.0.2." + n;
    await client.get("/profile").set("Forwarded", "for=" + ip)
      .set("X-Forwarded-For", ip).set("X-Vercel-Forwarded-For", ip).expect(n === 1 ? 204 : 429);
  }
});

it("falls back to the same socket for missing, ambiguous and invalid addresses", async () => {
  const client = fixture();
  await client.get("/profile").set("X-Forwarded-For", "192.0.2.1").expect(204);
  for (const value of ["192.0.2.2, 192.0.2.3", "bad", "192.0.2.4:443", "fe80::1%net"]) {
    await client.get("/profile").set("X-Vercel-Forwarded-For", value).expect(429);
  }
});

it("keeps IPv6 subnet and IPv4-mapped limits", async () => {
  const client = fixture();
  const hit = (ip: string) => client.get("/profile").set("X-Vercel-Forwarded-For", ip);
  await hit("2001:db8::1").expect(204);
  await hit("2001:db8::2").expect(429);
  await hit("192.0.2.8").expect(204);
  await hit("::ffff:192.0.2.8").expect(429);
});

it.each([10, 30])("allows exactly %i requests in the minute", async limit => {
  const client = fixture(limit);
  for (let i = 0; i < limit; i++) await client.get("/profile").expect(204);
  await client.get("/profile").expect(429);
});
