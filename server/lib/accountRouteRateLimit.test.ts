import express from "express";
import { rateLimit } from "express-rate-limit";
import request from "supertest";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { accountRouteRateLimitOptions } from "./accountRouteRateLimit.js";

describe("authenticated route rate limits", () => {
  it("limits one verified account without exhausting another account or route", async () => {
    const app = express();
    // Test-only identity injection. Production uses authMiddleware.
    app.use((req, _res, next) => {
      Object.assign(req, { user: { id: req.get("x-test-account") } });
      next();
    });
    app.get("/first", rateLimit(accountRouteRateLimitOptions(2)), (_req, res) => res.sendStatus(204));
    app.get("/second", rateLimit(accountRouteRateLimitOptions(2)), (_req, res) => res.sendStatus(204));
    for (let i = 0; i < 2; i++) {
      await request(app).get("/first").set("x-test-account", "a").expect(204);
    }
    await request(app).get("/first").set("x-test-account", "a").expect(429);
    await request(app).get("/first").set("x-test-account", "b").expect(204);
    await request(app).get("/second").set("x-test-account", "a").expect(204);
  });

  it("bounds requests without an attached account and ignores profile headers", async () => {
    const app = express();
    app.get("/", rateLimit(accountRouteRateLimitOptions(1)), (_req, res) => res.sendStatus(204));
    await request(app).get("/").set("X-VYVA-Profile", "a").expect(204);
    await request(app).get("/").set("X-VYVA-Profile", "b").expect(429);
  });

  it("rejects IP bursts before attempting authorization while retaining individual limits", async () => {
    const app = express();
    let authenticationCalls = 0;
    app.get("/", rateLimit({ windowMs: 60000, limit: 3, standardHeaders: false, legacyHeaders: false }),
      (req, _res, next) => {
        authenticationCalls++;
        Object.assign(req, { user: { id: req.get("x-test-account") } });
        next();
      },
      rateLimit(accountRouteRateLimitOptions(1)), (_req, res) => res.sendStatus(204));
    await request(app).get("/").set("x-test-account", "a").expect(204);
    await request(app).get("/").set("x-test-account", "a").expect(429);
    await request(app).get("/").set("x-test-account", "b").expect(204);
    await request(app).get("/").set("x-test-account", "c").expect(429);
    expect(authenticationCalls).toBe(3);
  });

  it("mounts coarse IP limits before auth and account limits after auth", () => {
    const source = readFileSync(new URL("../index.ts", import.meta.url), "utf8");
    expect(source).toContain('app.use("/api/onboarding", rateLimit({ windowMs: 60000, limit: 1200, standardHeaders: false, legacyHeaders: false }), authMiddleware, rateLimit(accountRouteRateLimitOptions(120)), onboardingRouter);');
    expect(source).toContain('app.get("/api/health/db", rateLimit({ windowMs: 60000, limit: 300, standardHeaders: false, legacyHeaders: false }), authMiddleware, requireAdminUser, rateLimit(accountRouteRateLimitOptions(30)), dbHealthHandler);');
    expect(source).toContain('app.use("/api/activity", rateLimit({ windowMs: 60000, limit: 2400, standardHeaders: false, legacyHeaders: false }), authMiddleware, rateLimit(accountRouteRateLimitOptions(240)), activityRouter);');
  });
});
