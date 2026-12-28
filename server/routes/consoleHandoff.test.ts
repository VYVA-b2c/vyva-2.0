import { handoffs } from "../../shared/consoleHandoff.fixtures";
import express from "express";
import request from "supertest";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { signMagicLoginToken, signToken } from "../lib/jwt.js";

const state = vi.hoisted(() => ({ role: "admin", status: "enabled", revoked: false }));
vi.mock("../db.js", () => ({
  db: { select: () => ({ from: () => ({ where: () => ({ limit: async () => [{
    ...state, email: "ops@example.test", password_hash: state.revoked ? "revoked:old" : "hash",
  }] }) }) }) },
}));
let app: ReturnType<typeof express>;
const secret = "1".repeat(64);
const origin = "https://v2.vyva.life";
const target = "/platform/accounts/new?product=home_care";
const code = "x".repeat(43);
const post = (source = origin) => request(app).post("/handoff").set("Origin", source);
let token: string;
const admin = () => post().set("Cookie", "vyva_session=" + token);
beforeEach(async () => {
  // Give each test its own router and rate-limit store. Keep the actual limit enabled.
  vi.resetModules();
  const { consoleHandoff } = await import("./consoleHandoff.js");
  app = express().use(express.json()).use("/handoff", consoleHandoff);
  token = await signToken("staff-1");
  vi.stubEnv("VYVA_ADMIN_HANDOFF_SECRET", secret);
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ code, ignored: secret })));
  Object.assign(state, { role: "admin", status: "enabled", revoked: false });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it.each(handoffs)("relays the authenticated subject and exact $label target for $vertical", async ({ target }) => {
  const response = await post().set("Authorization", "Bearer " + token).send({ target }).expect(200);
  expect(response.body).toEqual({ code });
  expect(response.headers["cache-control"]).toContain("no-store");
  expect(fetch).toHaveBeenCalledWith("https://console.vyva.life/api/v1/platform/admin-handoff", expect.objectContaining({
    method: "POST", redirect: "error", headers: { Authorization: "Bearer " + secret, "Content-Type": "application/json" },
    body: JSON.stringify({ subject: "staff-1", target }),
  }));
});

it("blocks anonymous, forged, purpose-specific, ordinary, disabled and revoked sessions", async () => {
  await post().send({ target }).expect(401);
  await post().set("x-user-id", "staff-1").send({ target }).expect(401);
  await post().set("Authorization", "Bearer " + await signMagicLoginToken("staff-1")).send({ target }).expect(403);
  state.role = "user";
  await admin().send({ target }).expect(403);
  state.role = "admin";
  state.status = "disabled";
  await admin().send({ target }).expect(403);
  state.status = "enabled";
  state.revoked = true;
  await admin().send({ target }).expect(401);
  expect(fetch).not.toHaveBeenCalled();
});

it("rejects foreign origins, arbitrary redirects and identity overrides", async () => {
  await post("https://other.vyva.life").send({ target }).expect(403);
  for (const body of [{ target, subject: "other" }, { target: "//evil.test" }, { target: target + "&next=evil" }]) {
    await admin().send(body).expect(400);
  }
  vi.stubEnv("VERCEL_ENV", "preview");
  await admin().send({ target }).expect(403);
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("VYVA_ADMIN_HANDOFF_SECRET", "");
  await admin().send({ target }).expect(403);
  expect(fetch).not.toHaveBeenCalled();
});

it("fails closed when Console declines the link or cannot be reached", async () => {
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({code}, {status:403})).mockRejectedValueOnce(Error("offline"));
  await admin().send({ target }).expect(403);
  await admin().send({ target }).expect(503);
});
