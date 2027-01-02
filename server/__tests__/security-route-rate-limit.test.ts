import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Verify the rate limit is mounted before authorization/database middleware.
// Do not import server/index.ts: its startup has production side effects.
const source = readFileSync(new URL("../index.ts", import.meta.url), "utf8");

describe("rate limits on CodeQL-flagged route mounts", () => {
  it.each([
    "app.use(\"/api/onboarding\", rateLimit({ windowMs: 60_000, limit: 120 }), authMiddleware, onboardingRouter);",
    "app.use(\"/api/activity\", rateLimit({ windowMs: 60_000, limit: 120 }), authMiddleware, activityRouter);",
    "app.get(\"/api/health/db\", rateLimit({ windowMs: 60_000, limit: 30 }), authMiddleware, requireAdminUser, dbHealthHandler);"
  ])("mounts the limiter before authentication: %s", (registration) => {
    expect(source).toContain(registration);
  });
});
