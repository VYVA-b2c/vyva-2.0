import { createHmac } from "node:crypto";
import express from "express";
import request from "supertest";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { journeySettings, type JourneySettings } from "../../shared/extraordinaryJourneys/settings.js";

const fake = vi.hoisted(() => ({ query: vi.fn(), profile: "profile-a", role: "elder" }));
vi.mock("../db.js", () => ({
  pool: { query: fake.query, connect: async () => ({ query: fake.query, release: vi.fn() }) },
}));
vi.mock("../lib/profileAccess.js", () => ({
  getActiveProfileContext: async () => ({ profileId: fake.profile, role: fake.role }),
}));
vi.mock("../middleware/entitlements.js", () => ({
  requireEntitlement: () => (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    req.entitlement = { profileId: fake.profile, tier: "core", feature: "voice_assistant" };
    next();
  },
}));

import catalogue from "../../shared/extraordinaryJourneys/catalogue.json" with { type: "json" };
import { enabledPerson, findPassages } from "../lib/extraordinaryJourneys/notes.js";
import { extraordinaryJourneysProviderRouter, extraordinaryJourneysRouter } from "./extraordinaryJourneys.js";

const endpoint = "/api/extraordinary-journeys";
const webhook = `${endpoint}/provider/post-call`;
const agent = "agent_example";
const branch = "agtbrch_b2c";
const signingSecret = "synthetic-webhook-secret";
const fetchStub = vi.fn();
const settings: JourneySettings = {
  mode_policy: "voice", start_channel: "app", language: "fr", adventure: "world",
  first_journey: "kyoto", avoid_topics: ["war"], detail_level: "light", playful_questions: true,
  schedule: { kind: "on_demand", start_date: null, end_date: null },
};

const app = express();
app.use(`${endpoint}/provider`, extraordinaryJourneysProviderRouter);
app.use(express.json(), (req, _res, next) => {
  req.user = { id: req.get("x-test-account") ?? "owner" };
  req.language = req.get("x-vyva-language");
  next();
});
app.use(endpoint, extraordinaryJourneysRouter);

let preferences: Map<string, { settings: JourneySettings; next_destination: string | null; keep_names: boolean }>;
let sessions: Map<string, {
  profile_id: string; tokenHash: string | null; outcome?: string;
  duration?: number; tool_calls: number; tool_receipts: Record<string, unknown>;
}>;

beforeEach(() => {
  fake.profile = "profile-a";
  fake.role = "elder";
  preferences = new Map();
  sessions = new Map();
  vi.stubEnv("VYVA_B2C_JOURNEYS_ENABLED", "true");
  vi.stubEnv("VYVA_B2C_JOURNEYS_TEST_OWNER", "owner");
  vi.stubEnv("VYVA_B2C_JOURNEYS_REVIEWED_KEYS", "kyoto");
  vi.stubEnv("ELEVENLABS_B2C_JOURNEYS_AGENT_ID", agent);
  vi.stubEnv("ELEVENLABS_B2C_JOURNEYS_BRANCH_ID", branch);
  vi.stubEnv("ELEVENLABS_API_KEY", "synthetic-api-key");
  vi.stubEnv("VYVA_B2C_JOURNEYS_TOOL_SECRET", "synthetic-tool-secret");
  vi.stubEnv("ELEVENLABS_B2C_JOURNEYS_WEBHOOK_SECRET", signingSecret);
  fetchStub.mockReset().mockImplementation(async () => Response.json({
    signed_url: `wss://api.elevenlabs.io/v1/convai/conversation?agent_id=${agent}&branch_id=${branch}&conversation_id=conv_123`,
    conversation_id: "conv_123",
  }));
  vi.stubGlobal("fetch", fetchStub);
  fake.query.mockReset().mockImplementation(async (sql: string, values: string[] = []) => {
    const [key, a, b] = values;
    if (/^(begin|commit|rollback|set local)/.test(sql)) return { rows: [] };
    if (sql.includes("insert into public.b2c_journey_preferences") && sql.includes("do nothing")) {
      if (!preferences.has(key)) preferences.set(key, { settings: {} as JourneySettings, next_destination: null, keep_names: true });
      return { rows: [] };
    }
    if (sql.includes("insert into public.b2c_journey_preferences")) {
      preferences.set(key, { next_destination: null, keep_names: true, ...preferences.get(key), settings: a as unknown as JourneySettings });
      return { rows: [] };
    }
    if (sql.includes("select settings,")) return { rows: [preferences.get(key)] };
    if (sql.includes("as \"durationSeconds\"")) {
      const session = [...sessions.values()].find((entry) => entry.profile_id === key && entry.outcome);
      return { rows: session ? [{ status: session.outcome, durationSeconds: session.duration }] : [] };
    }
    if (sql.includes("select timezone")) return { rows: [{ timezone: "Europe/Paris" }] };
    if (sql.includes("select title")) return { rows: [] };
    if (sql.includes("insert into public.b2c_journey_sessions")) {
      sessions.set(key, { profile_id: a, tokenHash: b, tool_calls: 0, tool_receipts: {} });
      return { rows: [] };
    }
    const session = sessions.get(key);
    if (sql.includes("for update of")) {
      return { rows: session?.tokenHash === a && !session.outcome ? [{ ...session, keep_names: true }] : [] };
    }
    if (sql.includes("set outcome =")) {
      if (session && !session.outcome) Object.assign(session, { outcome: a, duration: b, tokenHash: null, tool_receipts: {} });
      return { rows: [] };
    }
    if (sql.includes("set next_destination = $2")) {
      preferences.get(key)!.next_destination = a;
      return { rows: [] };
    }
    if (sql.includes("tool_calls = tool_calls + 1")) {
      session!.tool_calls++;
      Object.assign(session!.tool_receipts, JSON.parse(a));
      return { rows: [] };
    }
    throw new Error(`Unexpected SQL: ${sql}`);
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function callback(payload: unknown, signed = true, age = 0) {
  const raw = JSON.stringify(payload);
  const timestamp = Math.floor(Date.now() / 1000) - age;
  const signature = createHmac("sha256", signingSecret).update(`${timestamp}.${raw}`).digest("hex");
  return request(app).post(webhook).type("json").set("elevenlabs-signature", signed ? `t=${timestamp},v0=${signature}` : "").send(raw);
}

test("restricts the feature and every preference to the current owner profile", async () => {
  vi.stubEnv("VYVA_B2C_JOURNEYS_ENABLED", "false");
  await request(app).get(`${endpoint}/availability`).expect(200, { enabled: false });
  await request(app).put(`${endpoint}/preferences`).send(settings).expect(404);
  await request(app).post(webhook).expect(404);
  expect(fake.query).not.toHaveBeenCalled();
  vi.stubEnv("VYVA_B2C_JOURNEYS_ENABLED", "true");
  await request(app).get(`${endpoint}/availability`).set("x-test-account", "stranger").expect(200, { enabled: false });
  fake.role = "caregiver";
  await request(app).put(`${endpoint}/preferences`).send(settings).expect(404);
  fake.role = "elder";
  await request(app).put(`${endpoint}/preferences`).send({ ...settings, profile_id: "profile-b" }).expect(400);
  await request(app).put(`${endpoint}/preferences`).send(settings).expect(200, { settings });
  expect((await request(app).get(endpoint)).body.settings).toEqual(settings);
  fake.profile = "profile-b";
  expect((await request(app).get(endpoint)).body.settings).toBeNull();
});

test("enforces optional personal dates and rejects unreviewed content or a mismatched signed branch", async () => {
  await request(app).put(`${endpoint}/preferences`).send({ ...settings, first_journey: "marrakesh" }).expect(400);
  await request(app).put(`${endpoint}/preferences`).send({
    ...settings, schedule: { ...settings.schedule, start_date: "2099-12-01" },
  }).expect(200);
  await request(app).post(`${endpoint}/session`).expect(409, { code: "outside_dates" });
  expect(fetchStub).not.toHaveBeenCalled();
  await request(app).put(`${endpoint}/preferences`).send(settings).expect(200);
  fetchStub.mockResolvedValueOnce(Response.json({
    signed_url: `wss://api.elevenlabs.io/v1/convai/conversation?agent_id=${agent}&branch_id=agtbrch_wrong`,
    conversation_id: "conv_123",
  }));
  await request(app).post(`${endpoint}/session`).expect(503);
  expect(sessions.size).toBe(0);
});

test("starts a bound session and saves the tool result and signed post-call result exactly once", async () => {
  await request(app).put(`${endpoint}/preferences`).send(settings).expect(200);
  const { body: voice } = await request(app).post(`${endpoint}/session`).expect(200);
  expect(fetchStub.mock.calls[0][0].searchParams.get("branch_id")).toBe(branch);
  expect(voice.dynamic_variables).toMatchObject({ destination: "Kyoto", preferred_language: "fr" });
  const sessionToken = voice.dynamic_variables.secret__time_machine_session;
  const input = {
    conversation_id: "conv_123", request_id: "save-001", kind: "place", label: "Venice", participant_asked: true,
  };
  const interest = (body: object) => request(app).post(`${endpoint}/provider/interests`)
    .set("x-vyva-tool-secret", "synthetic-tool-secret").set("x-vyva-session-token", sessionToken).send(body);
  await interest({ ...input, conversation_id: "conv_foreign" }).expect(401);
  await interest({ ...input, participant_asked: false }).expect(400);
  await interest(input).expect(200, { status: "saved" });
  await interest(input).expect(200, { status: "saved" });
  await interest({ ...input, label: "Paris" }).expect(409);
  expect(sessions.get("conv_123")!.tool_calls).toBe(1);

  const payload = {
    type: "post_call_transcription",
    data: {
      agent_id: agent, branch_id: branch, conversation_id: "conv_123", transcript: [],
      metadata: { call_duration_secs: 31 },
      analysis: { transcript_summary: "discard this", data_collection_results: { journey_status: { value: "completed" } } },
      conversation_initiation_client_data: { dynamic_variables: { secret: "discard this too" } },
    },
  };
  await callback(payload, false).expect(401);
  await callback(payload, true, 600).expect(401);
  await callback({ ...payload, data: { ...payload.data, branch_id: "agtbrch_main" } }).expect(204);
  await callback({ ...payload, data: { ...payload.data, transcript: [{ message: "private" }] } }).expect(400);
  await callback({ ...payload, data: { ...payload.data, metadata: { audio_url: "audio" } } }).expect(400);
  expect(sessions.get("conv_123")!.outcome).toBeUndefined();
  await callback(payload).expect(204);
  await callback({ ...payload, data: { ...payload.data, metadata: { call_duration_secs: 99 } } }).expect(204);
  expect(sessions.get("conv_123")).toMatchObject({ tokenHash: null, tool_receipts: {} });
  expect(JSON.stringify([...sessions])).not.toContain("discard");
  expect((await request(app).get(endpoint)).body).toMatchObject({
    nextDestination: "Venice", lastResult: { status: "completed", durationSeconds: 31 },
  });
  await interest(input).expect(401);
});

test("binds failed starts to an existing conversation without creating unknown records", async () => {
  await request(app).put(`${endpoint}/preferences`).send(settings).expect(200);
  await request(app).post(`${endpoint}/session`).expect(200);
  const event = {
    type: "call_initiation_failure",
    data: { agent_id: agent, branch_id: branch, conversation_id: "conv_unknown", failure_reason: "do not store" },
  };
  await callback(event).expect(204);
  expect(sessions.size).toBe(1);
  expect(sessions.get("conv_123")!.outcome).toBeUndefined();
  await callback({ ...event, data: { ...event.data, conversation_id: "conv_123" } }).expect(204);
  expect((await request(app).get(endpoint)).body.lastResult).toEqual({ status: "not_started", durationSeconds: 0 });
  expect(JSON.stringify([...sessions])).not.toContain("do not store");
});

const toolHeaders = (token: string) => ({ "x-vyva-tool-secret": "synthetic-tool-secret", "x-vyva-session-token": token });

test("holds a meeting only with an exactly named person who is switched on", async () => {
  await request(app).put(`${endpoint}/preferences`).send({ ...settings, adventure: "people", first_journey: "joan_of_arc" }).expect(400);
  vi.stubEnv("VYVA_B2C_JOURNEYS_REVIEWED_KEYS", "kyoto,joan_of_arc");
  await request(app).put(`${endpoint}/preferences`).send({ ...settings, adventure: "people", first_journey: "joan_of_arc" }).expect(200);
  const { body: voice } = await request(app).post(`${endpoint}/session`).expect(200);
  expect(voice.dynamic_variables).toMatchObject({
    adventure: "people", historical_personality: "Joan of Arc", journey_mode: "personality", destination: "none",
  });
  const call = (path: string, body: object) => request(app).post(`${endpoint}/provider/${path}`)
    .set(toolHeaders(voice.dynamic_variables.secret__time_machine_session)).send({ conversation_id: "conv_123", ...body });

  const { body: dossier } = await call("documents", { query: "Jeanne d’Arc", kind: "personality" }).expect(200);
  expect(dossier).toMatchObject({ status: "found", name: "Joan of Arc", encounter_enabled: true });
  expect(dossier.passages.map(({ title }: { title: string }) => title)).toContain("opening scene for an encounter");
  for (const query of ["Marie Curie", "Joan", "Jules Verne"]) {
    await call("documents", { query, kind: "personality" }).expect(200, { status: "not_found" });
  }
  const { body: place } = await call("documents", { query: "Kyoto", kind: "place" }).expect(200);
  expect(place).toMatchObject({ status: "found", encounter_enabled: false });
  expect(place.passages[0].title).toBe("Today: Kyoto, Japan");

  const interest = { kind: "personality", participant_asked: true };
  await call("interests", { ...interest, request_id: "save-1", label: "Marie Curie" }).expect(200, { status: "unavailable" });
  await call("interests", { ...interest, request_id: "save-2", label: "Jeanne d’Arc" }).expect(200, { status: "saved" });
  expect(preferences.get("profile-a")!.next_destination).toBe("Joan of Arc");
});

test("every catalogue journey can be found in the notes", () => {
  vi.stubEnv("VYVA_B2C_JOURNEYS_REVIEWED_KEYS", catalogue.map(({ key }) => key).join(","));
  const people = catalogue.filter(({ adventure }) => adventure === "people");
  expect(people).toHaveLength(12);
  for (const entry of people) {
    for (const name of [entry.title, entry.variables.historical_personality!, ...Object.values(entry.labels!)]) {
      expect(enabledPerson(name)?.name, name).toBe(entry.title);
    }
  }
  const missing = catalogue.filter(({ adventure }) => adventure !== "people").filter(({ title }) => !findPassages(title).length).map(({ key }) => key);
  expect(missing).toEqual([]);
  expect(findPassages("quantum computing")).toEqual([]);
  for (const { key, hidden, labels } of catalogue) {
    expect(journeySettings.safeParse({ ...settings, first_journey: key }).success, key).toBe(true);
    if (!hidden) expect(Object.keys(labels!), key).toEqual(["fr", "es", "de", "pt", "it"]);
  }
});

test("starts without setup so VYVA asks where to go, and still remembers a destination", async () => {
  vi.stubEnv("VYVA_B2C_JOURNEYS_TEST_OWNER", "newcomer");
  const start = () => request(app).post(`${endpoint}/session`)
    .set({ "x-vyva-language": "es", "x-test-account": "newcomer" }).expect(200);
  const { body: voice } = await start();
  expect(voice.conversation_config_override.agent.language).toBe("es");
  expect(voice.dynamic_variables).toMatchObject({
    adventure: "none", surprise_journey: "no", destination: "none", historical_personality: "none", avoid_topics: "none",
  });
  expect((await request(app).get(endpoint).set("x-test-account", "newcomer")).body).toMatchObject({ enabled: true, settings: null });
  await request(app).post(`${endpoint}/provider/interests`).set(toolHeaders(voice.dynamic_variables.secret__time_machine_session))
    .send({ conversation_id: "conv_123", request_id: "save-1", kind: "place", label: "Kyoto", participant_asked: true })
    .expect(200, { status: "saved" });
  expect((await start()).body.dynamic_variables).toMatchObject({ destination: "Kyoto", surprise_journey: "no" });
});
