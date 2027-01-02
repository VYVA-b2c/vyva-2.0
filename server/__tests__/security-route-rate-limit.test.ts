import { readFileSync } from "node:fs";
import express from "express";
import { rateLimit } from "express-rate-limit";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { activityClientKey } from "../lib/activityRateLimit.js";

afterEach(() => vi.unstubAllEnvs());

// Verify the rate limit is mounted before authorization/database middleware.
// Do not import server/index.ts: its startup has production side effects.
const source = readFileSync(new URL("../index.ts", import.meta.url), "utf8");

describe("rate limits on CodeQL-flagged route mounts", () => {
  it.each([
    "app.use(\"/api/onboarding\", rateLimit({ windowMs: 60_000, limit: 120, keyGenerator: activityClientKey }), authMiddleware, onboardingRouter);",
    "app.use(\"/api/activity\", rateLimit({ windowMs: 60_000, limit: 120, keyGenerator: activityClientKey }), authMiddleware, activityRouter);",
    "app.get(\"/api/health/db\", rateLimit({ windowMs: 60_000, limit: 30, keyGenerator: activityClientKey }), authMiddleware, requireAdminUser, dbHealthHandler);"
  ])("mounts the limiter before authentication: %s", (registration) => {
    expect(source).toContain(registration);
  });
});

describe("proxy-safe limiter", () => {
  function appWithRateLimit() {
    const app = express();
    app.get("/", rateLimit({ windowMs: 60_000, limit: 1, keyGenerator: activityClientKey }), (_req, res) => res.sendStatus(204));
    return app;
  }

  it("uses validated Vercel edge addresses and ignores generic forwarded spoofing", async () => {
    vi.stubEnv("VERCEL", "1");
    const app = appWithRateLimit();
    await request(app).get("/").set("x-vercel-forwarded-for", "203.0.113.1").set("x-forwarded-for", "192.0.2.1").expect(204);
    await request(app).get("/").set("x-vercel-forwarded-for", "203.0.113.1").set("x-forwarded-for", "192.0.2.2").expect(429);
    await request(app).get("/").set("x-vercel-forwarded-for", "203.0.113.2").expect(204);
  });

  it("does not trust edge headers off Vercel or invalid address chains on Vercel", async () => {
    vi.stubEnv("VERCEL", "0");
    const local = appWithRateLimit();
    await request(local).get("/").set("x-vercel-forwarded-for", "203.0.113.1").expect(204);
    await request(local).get("/").set("x-vercel-forwarded-for", "203.0.113.2").expect(429);
    vi.stubEnv("VERCEL", "1");
    const edge = appWithRateLimit();
    await request(edge).get("/").set("x-vercel-forwarded-for", "203.0.113.1, 203.0.113.2").expect(204);
    await request(edge).get("/").set("x-vercel-forwarded-for", "invalid").expect(429);
  });

  it("normalizes IPv6 addresses within the same subnet", async () => {
    vi.stubEnv("VERCEL", "1");
    const app = appWithRateLimit();
    await request(app).get("/").set("x-vercel-forwarded-for", "2001:db8:0:1::1").expect(204);
    await request(app).get("/").set("x-vercel-forwarded-for", "2001:db8:0:1::2").expect(429);
  });
});
