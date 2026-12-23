import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ select: vi.fn(), verify: vi.fn(), cookie: vi.fn(), supabase: vi.fn() }));
vi.mock("../db.js", () => ({ db: { select: mocks.select } }));
vi.mock("../lib/jwt.js", () => ({ verifyToken: mocks.verify }));
vi.mock("../lib/sessionCookie.js", () => ({ readAuthSessionCookie: mocks.cookie }));
vi.mock("../lib/supabaseAuth.js", () => ({ verifySupabaseAccessToken: mocks.supabase }));
import { authMiddleware, requireUser } from "../middleware/auth.js";

function app() {
  const instance = express();
  instance.get("/protected", authMiddleware, requireUser, (_req, res) => res.json({ ok: true }));
  return instance;
}
describe("account verification database failures", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.verify.mockResolvedValue("user-1");
    mocks.select.mockImplementation(() => ({ from: () => ({ where: () => ({ limit: () => Promise.reject(new Error("max clients reached in session mode")) }) }) }));
  });
  it("returns 503 instead of rejecting a valid bearer credential as expired", async () => {
    const response = await request(app()).get("/protected").set("Authorization", "Bearer valid").expect(503);
    expect(response.body.code).toBe("AUTH_DATABASE_UNAVAILABLE");
    expect(response.body.error).not.toContain("expired");
  });
  it("fails closed with 503 for cookie sessions too", async () => {
    mocks.cookie.mockReturnValue("cookie-token");
    await request(app()).get("/protected").expect(503);
  });
  it("still rejects invalid credentials with 401", async () => {
    mocks.verify.mockResolvedValue(null);
    mocks.supabase.mockResolvedValue(null);
    await request(app()).get("/protected").set("Authorization", "Bearer invalid").expect(401);
    expect(mocks.select).not.toHaveBeenCalled();
  });
  it("still rejects revoked accounts with 401", async () => {
    mocks.select.mockImplementation(() => ({ from: () => ({ where: () => ({ limit: async () => [{ email: "test@example.test", password_hash: "revoked:hash", onboarding_intent: null }] }) }) }));
    await request(app()).get("/protected").set("Authorization", "Bearer revoked").expect(401);
  });
  it("can recover through an independently verified cookie without granting access on the failed lookup", async () => {
    mocks.cookie.mockReturnValue("cookie-token");
    mocks.verify.mockImplementation(async (token) => token === "cookie-token" ? null : "user-1");
    mocks.supabase.mockResolvedValue({ id: "cookie-user" });
    await request(app()).get("/protected").set("Authorization", "Bearer valid").expect(200);
  });
});
