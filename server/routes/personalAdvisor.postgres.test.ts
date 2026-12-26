import fs from "node:fs";
import express from "express";
import pg from "pg";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultAdvisorSettings } from "../../shared/personalAdvisor.js";
import * as store from "../lib/personalAdvisor/store.js";

// The real routes and SQL against a disposable PostgreSQL schema. The provider and the letter reader are mocked.
const url = process.env.TASK10_POSTGRES_URL;
const schema = "personal_advisor_test";
const migration = fs.readFileSync(new URL("../../migrations/20261227090000_personal_advisor.sql", import.meta.url), "utf8").replaceAll("public.", `${schema}.`);
const state = vi.hoisted(() => ({ pool: null as unknown as import("pg").Pool, profileId: "ana", role: "elder" as string }));
vi.mock("../db.js", () => {
  const row = { name: "Ana", language: "es", preference: null };
  return { pool: { query: (...args: unknown[]) => (state.pool.query as (...input: unknown[]) => unknown)(...args) }, db: { select: () => ({ from: () => ({ where: () => ({ limit: async () => [row] }) }) }) } };
});
vi.mock("../lib/profileAccess.js", () => ({ getActiveProfileContext: async () => ({ profileId: state.profileId, role: state.role }) }));
vi.mock("./documentHelpReader.js", () => ({ readDocumentHelp: vi.fn(async (image: unknown) => (image ? { status: "read", summary: "A bill" } : null)) }));

describe("personal advisor migration", () => {
  it("only adds its own tables and turns RLS on for each", () => {
    expect(migration).not.toMatch(/\b(drop|delete from|update \S+ set|insert into|alter table (?!\S*personal_advisor_))\b/i);
    expect(migration.match(/enable row level security/g)).toHaveLength(migration.match(/create table/g)!.length);
    expect(migration).not.toMatch(/create policy/i);
  });
  it("does not reuse a table name that Core already has", () => {
    const schemaSource = fs.readFileSync(new URL("../../shared/schema.ts", import.meta.url), "utf8");
    const names = [...migration.matchAll(/create table \w+\.(\w+)/g)].map(([, name]) => name);
    expect(names).toHaveLength(3);
    for (const name of names) expect(schemaSource).not.toContain(`"${name}"`);
    expect(migration).not.toMatch(/if not exists \w+\./);
  });
});

describe.runIf(url)("personal advisor on PostgreSQL", () => {
  const settings = { ...defaultAdvisorSettings("es"), remember: true, budget: "50 €", priorities: ["price" as const] };
  const calculation = { horizon_months: 12, currency: "EUR", options: [] } as never;
  let app: express.Express;
  let actor = "ana";
  beforeAll(async () => {
    if (!/task10.*(test|tmp|ci|scratch)/i.test(new URL(url!).pathname)) throw new Error("Disposable PostgreSQL database required");
    state.pool = new pg.Pool({ connectionString: url, options: `-c search_path=${schema}` });
    await state.pool.query(`drop schema if exists ${schema} cascade; create schema ${schema}; create table ${schema}.profiles (id text primary key); insert into ${schema}.profiles values ('ana'), ('luis')`);
    await state.pool.query(migration);
    for (const [name, value] of Object.entries({
      PERSONAL_ADVISOR_ENABLED: "true", ELEVENLABS_API_KEY: "synthetic", ELEVENLABS_ADVISOR_AGENT_ID: "agent_synthetic0001",
      ELEVENLABS_ADVISOR_TOOL_SECRET: "t".repeat(40), ADVISOR_SESSION_SECRET: "s".repeat(40),
    })) vi.stubEnv(name, value);
    const router = (await import("./personalAdvisor.js")).default;
    app = express().use(express.json(), (req, _res, next) => { Object.assign(req, { user: { id: actor } }); next(); }, router);
  });
  beforeEach(async () => {
    Object.assign(state, { profileId: "ana", role: "elder" });
    actor = "ana";
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ signed_url: "wss://synthetic.invalid/session" })));
    await state.pool.query("truncate personal_advisor_comparisons, personal_advisor_sessions, personal_advisor_preferences cascade");
  });
  afterAll(async () => {
    vi.unstubAllGlobals(); vi.unstubAllEnvs();
    await state.pool.query(`drop schema ${schema} cascade`);
    await state.pool.end();
  });

  it("saves settings, keeps the first agreement, and deletes what was remembered when it is withdrawn", async () => {
    expect((await request(app).get("/")).body).toMatchObject({ enabled: true, canStart: true, settings: { language: "es", remember: false }, comparisons: [] });
    await request(app).put("/settings").send(settings).expect(200);
    const consent = async () => (await state.pool.query("select consent_at, consent_by, budget from personal_advisor_preferences")).rows[0];
    const first = await consent();
    await request(app).put("/settings").send({ ...settings, budget: "60 €" }).expect(200);
    expect(await consent()).toEqual({ ...first, budget: "60 €" });
    expect((await request(app).get("/")).body.settings).toEqual({ ...settings, budget: "60 €" });
    await request(app).put("/settings").send({ ...settings, remember: false }).expect(400, { code: "consent_required" });
    await request(app).put("/settings").send({ ...settings, budget: "600 123 456" }).expect(400, { code: "personal_number" });
    await request(app).put("/settings").send(defaultAdvisorSettings("es")).expect(200);
    expect(await consent()).toEqual({ consent_at: null, consent_by: null, budget: "" });
    await expect(state.pool.query("update personal_advisor_preferences set budget = 'x'")).rejects.toThrow("personal_advisor_preferences_need_consent");
  });

  it("does not let someone else agree for the person", async () => {
    Object.assign(state, { role: "caregiver" }); actor = "daughter";
    await request(app).put("/settings").send(settings).expect(403, { code: "person_must_agree" });
    await request(app).put("/settings").send(defaultAdvisorSettings("fr")).expect(200);
  });

  it("starts a conversation, adds a letter, and forgets it at the end", async () => {
    await store.saveSettings(state.pool, "ana", "ana", settings);
    const { body } = await request(app).post("/session").send({ request: "Compare phone plans" }).expect(200);
    expect(body.dynamic_variables).toMatchObject({ preferred_name: "Ana", budget_range: "50 €", memory_consent: "granted", current_request: "Compare phone plans" });
    await request(app).post(`/session/${body.session_id}/document`).send({}).expect(400);
    await request(app).post(`/session/${body.session_id}/document`).send({ image: "synthetic" }).expect(200, { status: "read" });
    await store.saveCalculation(state.pool, body.session_id, calculation);
    expect(await store.bindSession(state.pool, body.session_id, "conv_1")).toMatchObject({ document: { summary: "A bill" }, calculation });
    state.profileId = "luis";
    await request(app).post(`/session/${body.session_id}/document`).send({ image: "synthetic" }).expect(404);
    await request(app).post(`/session/${body.session_id}/end`).expect(204);
    expect(await store.bindSession(state.pool, body.session_id, "conv_1")).toMatchObject({ profile_id: "ana" });
    state.profileId = "ana";
    await request(app).post(`/session/${body.session_id}/end`).expect(204);
    expect(await store.bindSession(state.pool, body.session_id, "conv_1")).toBe("ended");
    expect((await state.pool.query("select document, calculation from personal_advisor_sessions")).rows).toEqual([{ document: null, calculation: null }]);
  });

  it("ties a session to one conversation, even when two calls race", async () => {
    const one = await store.createSession(state.pool, { realm: "b2c", profileId: "ana" }, "es", ["bills"]);
    const two = await store.createSession(state.pool, { realm: "b2c", profileId: "luis" }, "es", ["bills"]);
    const race = await Promise.all(["conv_a", "conv_b"].map((id) => store.bindSession(state.pool, one!.id, id)));
    expect(race.filter((result) => result === "other_conversation")).toHaveLength(1);
    const bound = (await state.pool.query("select conversation_id from personal_advisor_sessions where id = $1", [one!.id])).rows[0].conversation_id;
    expect(await store.bindSession(state.pool, two!.id, bound)).toBe("other_conversation");
    await state.pool.query("update personal_advisor_sessions set expires_at = now() - interval '1 minute' where id = $1", [one!.id]);
    expect(await store.bindSession(state.pool, one!.id, bound)).toBe("ended");
  });

  it("limits daily sessions per person and uses each bridge token once", async () => {
    for (let count = 0; count < store.ADVISOR_DAILY_SESSIONS; count += 1) expect(await store.createSession(state.pool, { realm: "b2c", profileId: "ana" }, "es", ["bills"])).not.toBeNull();
    await request(app).post("/session").send({}).expect(429);
    expect(fetch).not.toHaveBeenCalled();
    expect(await store.createSession(state.pool, { realm: "b2c", profileId: "luis" }, "es", ["bills"])).not.toBeNull();
    const owner = { realm: "b2b" as const, organisationId: "org", workspaceId: "ws", personId: "p", actorId: "staff", jti: "once" };
    expect(await store.createSession(state.pool, owner, "es", ["bills"])).not.toBeNull();
    expect(await store.createSession(state.pool, owner, "es", ["bills"])).toBeNull();
  });

  it("saves a comparison once, shows it only to its owner and exports and deletes it with the account", async () => {
    const { id } = (await store.createSession(state.pool, { realm: "b2c", profileId: "ana" }, "es", ["bills"]))!;
    const input = { profileId: "ana", sessionId: id, key: "k", title: "Phone plans", category: "subscription_or_service" as const, language: "es" as const, content: { calculation, priorities: [], questions: [] } };
    const saved = await store.saveComparison(state.pool, input);
    expect(await store.saveComparison(state.pool, input)).toBe(saved);
    expect((await request(app).get("/")).body.comparisons).toHaveLength(1);
    state.profileId = "luis";
    expect((await request(app).get("/")).body.comparisons).toEqual([]);
    await request(app).delete(`/comparisons/${saved}`).expect(404);
    expect((await store.exportAdvisorData(state.pool, "ana")).comparisons).toHaveLength(1);
    state.profileId = "ana";
    await request(app).delete(`/comparisons/${saved}`).expect(204);
    await store.saveComparison(state.pool, input);
    await store.saveSettings(state.pool, "ana", "ana", settings);
    await state.pool.query("delete from profiles where id = 'ana'");
    expect(await store.exportAdvisorData(state.pool, "ana")).toEqual({ preferences: [], comparisons: [], sessions: [] });
    await state.pool.query("insert into profiles values ('ana')");
  });

  it("is invisible while switched off, and exports nothing before the migration", async () => {
    vi.stubEnv("PERSONAL_ADVISOR_ENABLED", "");
    await request(app).get("/").expect(200, { enabled: false });
    for (const [method, path] of [["put", "/settings"], ["post", "/session"]] as const) await request(app)[method](path).send({}).expect(404);
    vi.stubEnv("PERSONAL_ADVISOR_ENABLED", "true");
    const missing = { query: async () => { throw Object.assign(new Error("relation does not exist"), { code: "42P01" }); } };
    expect(await store.exportAdvisorData(missing, "ana")).toEqual({ preferences: [], comparisons: [], sessions: [] });
  });
});
