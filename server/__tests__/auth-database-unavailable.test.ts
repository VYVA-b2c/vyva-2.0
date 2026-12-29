import type { Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ select: vi.fn(), verify: vi.fn(), cookie: vi.fn(), supabase: vi.fn() }));
vi.mock("../db.js", () => ({ db: { select: mocks.select } }));
vi.mock("../lib/jwt.js", () => ({ verifyToken: mocks.verify }));
vi.mock("../lib/sessionCookie.js", () => ({ readAuthSessionCookie: mocks.cookie }));
vi.mock("../lib/supabaseAuth.js", () => ({ verifySupabaseAccessToken: mocks.supabase }));
import { authMiddleware } from "../middleware/auth.js";

async function authenticate(bearer?: string) {
  const req = { headers: bearer ? { authorization: `Bearer ${bearer}` } : {} } as Request;
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  const next = vi.fn();
  await authMiddleware(req, res as unknown as Response, next);
  return { req, res, next };
}
describe("account verification database failures", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.verify.mockResolvedValue("user-1");
    mocks.select.mockImplementation(() => ({ from: () => ({ where: () => ({ limit: () => Promise.reject(new Error("max clients reached in session mode")) }) }) }));
  });
  it("returns 503 instead of rejecting a valid bearer credential as expired", async () => {
    const { res, next } = await authenticate("valid");
    expect(res.status).toHaveBeenCalledWith(503);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: "AUTH_DATABASE_UNAVAILABLE" }));
    expect(next).not.toHaveBeenCalled();
  });
  it("fails closed with 503 for cookie sessions too", async () => {
    mocks.cookie.mockReturnValue("cookie-token");
    const { res, next } = await authenticate();
    expect(res.status).toHaveBeenCalledWith(503);
    expect(next).not.toHaveBeenCalled();
  });
  it("still rejects invalid credentials with 401", async () => {
    mocks.verify.mockResolvedValue(null);
    mocks.supabase.mockResolvedValue(null);
    const { res, next } = await authenticate("invalid");
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
    expect(mocks.select).not.toHaveBeenCalled();
  });
  it("still rejects revoked accounts with 401", async () => {
    mocks.select.mockImplementation(() => ({ from: () => ({ where: () => ({ limit: async () => [{ email: "test@example.test", password_hash: "revoked:hash", onboarding_intent: null }] }) }) }));
    const { res, next } = await authenticate("revoked");
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });
  it("can recover through an independently verified cookie without granting access on the failed lookup", async () => {
    mocks.cookie.mockReturnValue("cookie-token");
    mocks.verify.mockImplementation(async (token) => token === "cookie-token" ? null : "user-1");
    mocks.supabase.mockResolvedValue({ id: "cookie-user" });
    const { req, res, next } = await authenticate("valid");
    expect(next).toHaveBeenCalledOnce();
    expect(req.user?.id).toBe("cookie-user");
    expect(res.status).not.toHaveBeenCalled();
  });
});
