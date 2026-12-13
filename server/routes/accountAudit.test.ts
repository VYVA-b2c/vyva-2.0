import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ execute: vi.fn() }));
vi.mock("../db.js", () => ({ db: { execute: mocks.execute } }));
vi.mock("../middleware/auth.js", () => ({
  authMiddleware: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    if (req.headers["x-fixture-role"]) req.user = { id: "fixture", role: String(req.headers["x-fixture-role"]) }; next();
  },
  requireUser: (req: express.Request, res: express.Response, next: express.NextFunction) => req.user ? next() : res.sendStatus(401),
  requireAdminUser: (req: express.Request, res: express.Response, next: express.NextFunction) => req.user?.role === "admin" ? next() : res.sendStatus(403),
}));
import { accountAuditRouter } from "./accountAudit.js";
const app = express(); app.use("/audit", accountAuditRouter);
beforeEach(() => { mocks.execute.mockReset(); });
describe("restricted account audit history", () => {
  it("refuses anonymous and ordinary accounts before reading history", async () => {
    await request(app).get("/audit?accountId=test").expect(401);
    await request(app).get("/audit?accountId=test").set("x-fixture-role", "user").expect(403);
    expect(mocks.execute).not.toHaveBeenCalled();
  });
  it("validates the target, cursor and bounded page size", async () => {
    for (const q of ["", "?accountId=x&limit=101", "?accountId=x&before=bad", "?accountId=x&limit=0"]) {
      await request(app).get(`/audit${q}`).set("x-fixture-role", "admin").expect(400);
    }
    expect(mocks.execute).not.toHaveBeenCalled();
  });
  it("returns saved evidence with pagination and explicit attribution limits", async () => {
    mocks.execute.mockResolvedValue({ rows: [{ id: "3" }, { id: "2" }, { id: "1" }] });
    const r = await request(app).get("/audit?accountId=test&limit=2").set("x-fixture-role", "admin").expect(200);
    expect(r.body.items).toEqual([{ id: "3" }, { id: "2" }]); expect(r.body.nextBefore).toBe("2");
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(r.body.qualification).toContain("not proof of the human");
  });
  it("fails closed if the audit store cannot be read", async () => {
    mocks.execute.mockRejectedValue(new Error("unavailable"));
    await request(app).get("/audit?accountId=test").set("x-fixture-role", "admin").expect(503);
  });
  it("rate-limits requests before authentication/history access", async () => {
    mocks.execute.mockResolvedValue({ rows: [] });
    let response: request.Response | undefined;
    for (let i = 0; i < 61; i++) response = await request(app).get("/audit?accountId=test");
    expect(response?.status).toBe(429);
    expect(mocks.execute).not.toHaveBeenCalled();
  });
});
