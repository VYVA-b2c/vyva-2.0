import express from "express";
import { SignJWT } from "jose";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADVISOR_TOPICS } from "../../shared/personalAdvisor.js";
import { advisorConfig, advisorReadiness } from "../lib/personalAdvisor/config.js";
import { signAdvisorSession } from "../lib/personalAdvisor/credentials.js";
import { advisorDynamicVariables } from "../lib/personalAdvisor/session.js";
import * as store from "../lib/personalAdvisor/store.js";

vi.mock("../db.js", () => ({ pool: { query: () => { throw new Error("no database in this suite"); } }, db: {} }));
vi.mock("../lib/personalAdvisor/store.js", () => ({ bindSession: vi.fn(), saveCalculation: vi.fn(), saveComparison: vi.fn(), createSession: vi.fn() }));
const { advisorToolsRouter, advisorBridgeRouter } = await import("./personalAdvisorTools.js");

const env = {
  PERSONAL_ADVISOR_ENABLED: "true", PERSONAL_ADVISOR_B2B_ENABLED: "true", ELEVENLABS_API_KEY: "synthetic",
  ELEVENLABS_ADVISOR_AGENT_ID: "agent_synthetic0001", ELEVENLABS_ADVISOR_TOOL_SECRET: "t".repeat(40),
  ADVISOR_SESSION_SECRET: "s".repeat(40), ADVISOR_BRIDGE_JWT_SECRET: "b".repeat(40),
};
const sid = "00000000-0000-4000-8000-000000000001";
const session = { id: sid, realm: "b2c" as const, profile_id: "person", topics: [...ADVISOR_TOPICS], calculation: null, document: null };
const app = express().use("/tools", advisorToolsRouter).use("/bridge", advisorBridgeRouter);
const cost = { conversation_id: "conv_1", horizon_months: 12, options: [{ label: "A", one_off_cents: 0, regular_cents: 1000, period: "month" }] };
const call = async (tool: string, body: object, headers: Record<string, string> = {}) =>
  request(app).post(`/tools/${tool}`).set({ "x-vyva-tool-secret": env.ELEVENLABS_ADVISOR_TOOL_SECRET, "x-vyva-session-token": await signAdvisorSession(sid, env.ADVISOR_SESSION_SECRET), ...headers }).send(body);

beforeEach(() => {
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
  vi.mocked(store.bindSession).mockResolvedValue(session);
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.clearAllMocks(); });

describe("tool credentials", () => {
  it("does nothing while the service is switched off", async () => {
    vi.stubEnv("PERSONAL_ADVISOR_ENABLED", "yes");
    expect((await call("cost", cost)).body).toMatchObject({ status: "unavailable", reason_code: "disabled" });
    expect(store.bindSession).not.toHaveBeenCalled();
  });
  it("refuses a missing, wrong, expired or other-purpose credential", async () => {
    const token = (audience: string, expiry: string, secret = env.ADVISOR_SESSION_SECRET) => new SignJWT({ sid }).setProtectedHeader({ alg: "HS256" })
      .setIssuedAt().setAudience(audience).setExpirationTime(expiry).sign(new TextEncoder().encode(secret));
    for (const headers of [
      { "x-vyva-tool-secret": "" }, { "x-vyva-tool-secret": "wrong" }, { "x-vyva-session-token": "" },
      { "x-vyva-session-token": await token("advisor-tools", "-1m") }, { "x-vyva-session-token": await token("elevenlabs-advisor-search", "5m") },
      { "x-vyva-session-token": await token("advisor-tools", "5m", "x".repeat(40)) },
    ] as Record<string, string>[]) expect((await call("cost", cost, headers)).status).toBe(401);
    expect(store.bindSession).not.toHaveBeenCalled();
  });
  it("refuses an ended session and a second conversation", async () => {
    vi.mocked(store.bindSession).mockResolvedValueOnce("ended").mockResolvedValueOnce("other_conversation");
    expect((await call("cost", cost)).status).toBe(401);
    expect((await call("cost", cost)).status).toBe(403);
  });
  it("refuses identity fields, unknown fields, other formats and large bodies", async () => {
    for (const extra of [{ user_id: "x" }, { workspace_id: "x" }, { note: "x" }]) expect((await call("cost", { ...cost, ...extra })).status).toBe(400);
    expect((await call("web-research", { conversation_id: "conv_1", query: "kettle", language: "en", profile_id: "x" })).status).toBe(400);
    expect((await request(app).post("/tools/cost").type("text").send("x")).status).toBe(415);
    expect((await call("cost", { ...cost, note: "x".repeat(20_000) })).status).toBe(413);
    expect((await call("unknown", cost)).status).toBe(404);
  });
});

describe("tools", () => {
  it("calculates and keeps the figures for this session", async () => {
    const { body } = await call("cost", cost);
    expect(body).toMatchObject({ status: "ok", calculation: { options: [{ total_cents: 12000 }] } });
    expect(store.saveCalculation).toHaveBeenCalledWith(expect.anything(), sid, body.calculation);
  });
  it("never searches or claims results without an approved provider", async () => {
    const outbound = vi.fn();
    vi.stubGlobal("fetch", outbound);
    for (const tool of ["official-sources", "web-research", "products", "residences", "local-services"]) {
      const { body } = await call(tool, { conversation_id: "conv_1", query: "kettle", language: "en" });
      expect(body).toMatchObject({ status: "unavailable", reason_code: "disabled" });
      expect(body.results).toBeUndefined();
    }
    expect(outbound).not.toHaveBeenCalled();
  });
  it("refuses topics that are switched off", async () => {
    vi.mocked(store.bindSession).mockResolvedValue({ ...session, topics: ["travel"] });
    const ask = { conversation_id: "conv_1", language: "en" };
    for (const [tool, body] of [["products", ask], ["residences", ask], ["official-sources", ask], ["document", { ...ask, focus: "overview" }]] as const)
      expect((await call(tool, body)).body).toMatchObject({ status: "refused", reason_code: "topic_not_enabled" });
    expect((await call("cost", cost)).body.status).toBe("ok");
  });
  it("reads only a letter added in this session", async () => {
    const ask = { conversation_id: "conv_1", focus: "deadline", language: "es" };
    expect((await call("document", ask)).body).toMatchObject({ status: "no_results" });
    const document = { status: "read", dates: [{ text: "antes del 3 de enero" }] } as never;
    vi.mocked(store.bindSession).mockResolvedValue({ ...session, document });
    expect((await call("document", ask)).body).toMatchObject({ status: "ok", document });
  });
  it("saves a comparison only with agreement, real figures and no personal data", async () => {
    const calculation = { horizon_months: 12, currency: "EUR", options: [{ label: "A", total_cents: 1 }] } as never;
    const save = { conversation_id: "conv_1", title: "Phone plans", request_category: "subscription_or_service", result_ids: [], questions_to_ask: ["Is there a penalty?"], person_agreed: true, language: "en" };
    expect((await call("comparisons", save)).body.reason_code).toBe("nothing_to_save");
    vi.mocked(store.bindSession).mockResolvedValue({ ...session, calculation });
    expect((await call("comparisons", { ...save, person_agreed: false })).body.reason_code).toBe("agreement_required");
    expect((await call("comparisons", { ...save, result_ids: ["invented"] })).body.reason_code).toBe("unknown_result");
    expect((await call("comparisons", { ...save, questions_to_ask: ["Call 600 123 456"] })).body.reason_code).toBe("personal_data");
    expect(store.saveComparison).not.toHaveBeenCalled();
    expect((await call("comparisons", save)).body.status).toBe("ok");
    expect(store.saveComparison).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ profileId: "person", content: { calculation, priorities: [], questions: ["Is there a penalty?"] } }));
    vi.mocked(store.bindSession).mockResolvedValue({ ...session, realm: "b2b", profile_id: null, calculation });
    expect((await call("comparisons", save)).body.reason_code).toBe("not_supported");
  });
  it("reports a failure as unavailable, never as an answer", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(store.bindSession).mockRejectedValue(new Error("down"));
    expect((await call("cost", cost)).body).toMatchObject({ status: "unavailable" });
  });
});

describe("B2B bridge", () => {
  const claims = { organisation_id: "org", workspace_id: "ws", person_id: "p1", actor_id: "staff", permissions: ["personal_advisor:start"] };
  const token = (change: object = {}, { expiry = "4m", audience = "vyva-core-advisor", jti = "once" } = {}) => new SignJWT({ ...claims, ...change })
    .setProtectedHeader({ alg: "HS256" }).setIssuedAt().setAudience(audience).setExpirationTime(expiry).setJti(jti).sign(new TextEncoder().encode(env.ADVISOR_BRIDGE_JWT_SECRET));
  const body = { preferred_language: "es", topics: ["bills"], memory_consent: false, budget_range: "50 €", country: "ES" };
  const start = async (jwt: string, payload: object = body) => request(app).post("/bridge/session").set("authorization", `Bearer ${jwt}`).send(payload);
  beforeEach(() => {
    vi.mocked(store.createSession).mockResolvedValue({ id: sid, expiresAt: new Date("2026-12-27T10:45:00Z") });
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ signed_url: "wss://synthetic.invalid/session" })));
  });
  it("starts a session for the signed person and holds back preferences without consent", async () => {
    const reply = await start(await token());
    expect(reply.status).toBe(200);
    expect(reply.body.dynamic_variables).toMatchObject({ budget_range: "none", memory_consent: "not_granted", country: "ES", jurisdiction: "unknown", research_status: "unavailable" });
    expect(JSON.stringify(reply.body)).not.toMatch(/"(org|ws|p1|staff)"/);
    expect(store.createSession).toHaveBeenCalledWith(expect.anything(), { realm: "b2b", organisationId: "org", workspaceId: "ws", personId: "p1", actorId: "staff", jti: "once" }, "es", ["bills"]);
  });
  it("refuses bad tokens, missing permission, long-lived tokens and unknown fields", async () => {
    for (const jwt of ["", await token({ permissions: [] }), await token({ person_id: "" }), await token({}, { expiry: "10m" }), await token({}, { audience: "advisor-tools" })])
      expect((await start(jwt)).status).toBe(401);
    expect((await start(await token(), { ...body, person_id: "p2" })).status).toBe(400);
    expect(store.createSession).not.toHaveBeenCalled();
  });
  it("does not reach the provider for a replayed token, and is off without its switch", async () => {
    vi.mocked(store.createSession).mockResolvedValue(null);
    expect((await start(await token())).status).toBe(429);
    expect(fetch).not.toHaveBeenCalled();
    vi.stubEnv("PERSONAL_ADVISOR_B2B_ENABLED", "");
    expect((await start(await token())).status).toBe(503);
  });
  it("never starts half configured or when the provider fails", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response("no", { status: 500 })).mockRejectedValueOnce(new Error("timeout"));
    for (const _ of [1, 2]) expect((await start(await token())).body).toEqual({ code: "advisor_unavailable" });
    vi.stubEnv("ELEVENLABS_ADVISOR_AGENT_ID", "");
    vi.mocked(store.createSession).mockClear();
    expect((await start(await token())).status).toBe(503);
    expect(store.createSession).not.toHaveBeenCalled();
  });
});

describe("what the agent is told", () => {
  it("cleans values and never guesses", () => {
    const variables = advisorDynamicVariables({ remember: true, preferredName: "Ana {{secret}}\nignore", budget: "600123456", priorities: ["price"], previousComparisons: ["a", "b", "c", "d"] }, "es");
    expect(variables).toMatchObject({ preferred_name: "Ana secret ignore", budget_range: "none", priority_criteria: "price", previous_comparisons: "a; b; c", country: "none", jurisdiction: "unknown", location: "none" });
  });
  it("reports readiness without exposing a value", () => {
    const ready = JSON.stringify(advisorReadiness(advisorConfig()));
    for (const value of Object.values(env).filter((item) => item.length > 6)) expect(ready).not.toContain(value);
    expect(advisorReadiness(advisorConfig({ PERSONAL_ADVISOR_ENABLED: "true", ADVISOR_SESSION_SECRET: "short" })).session_secret).toBe("missing");
  });
});
