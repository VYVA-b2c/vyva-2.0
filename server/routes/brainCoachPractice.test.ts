import express from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getActiveProfileContext } from "../lib/profileAccess.js";
import { openStudioVoice } from "../lib/brainCoach/studioClient.js";
import { VoiceSessions } from "../lib/brainCoach/voiceSessions.js";
import brainCoach from "./brainCoach.js";
import { practiceProgram, practicePrograms } from "./brainCoachPractice.js";

const poolQuery = vi.hoisted(() => vi.fn());

// Mocking the module keeps this file importable with no
// DATABASE_URL, which is what lets CI run it at all — server/db.ts throws on
// import when no connection string is configured.
vi.mock("../db.js", () => ({ pool: { query: poolQuery }, db: {} }));
vi.mock("../lib/profileAccess.js", () => ({ getActiveProfileContext: vi.fn() }));
vi.mock("../lib/brainCoach/studioClient.js", async original => ({
  ...await original<typeof import("../lib/brainCoach/studioClient.js")>(), openStudioVoice: vi.fn(),
}));

const member = "synthetic-member";
const program = "voice_practice_en_v1";
const de = "voice_practice_de_v1";
const es = "voice_practice_es_v1";
const app = express();
app.use(express.json(), (req, _res, next) => {
  Object.assign(req, { user: { id: member } });
  next();
});
app.use(brainCoach);

describe("Studio practice launch", () => {
  beforeEach(() => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("VYVA_BRAIN_COACH_PRODUCT_TOKEN", "test".repeat(12));
    vi.stubEnv("VYVA_BRAIN_COACH_VOICE_PILOT_USER_IDS", member);
    vi.stubEnv("BRAIN_COACH_VOICE_PROGRAM_KEY", program);
    vi.stubEnv("BRAIN_COACH_VOICE_PROVIDER", "openai");
    vi.mocked(getActiveProfileContext).mockResolvedValue(
      { profileId: member, role: "elder" } as Awaited<ReturnType<typeof getActiveProfileContext>>,
    );
    poolQuery.mockResolvedValue({ rows: [{ program_key: program }] });
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); vi.clearAllMocks(); });

  it("only returns the signed-in member's assigned pilot configuration", async () => {
    const reply = await request(app).post("/voice-token").send({ profileId: member }).expect(200);
    expect(reply.body).toEqual({ provider: "studio", program_key: program, profile_id: member });
    await request(app).post("/voice-token").send({ profileId: "different" }).expect(403);
  });
  it("uses the same Studio session from the existing Brain Coach voice button", async () => {
    const status = await request(app).get("/practice/status").expect(200);
    expect(status.body).toEqual({
      enabled: true, profileId: member, practiceProgram: program, practicePrograms: [program],
    });
    const launch = await request(app).post("/voice-token").send({}).expect(200);
    expect(launch.body.profile_id).toBe(member);
    expect(launch.body.provider).toBe("studio");
    vi.stubEnv("VYVA_BRAIN_COACH_VOICE_PILOT_USER_IDS", "");
    const unavailable = await request(app).get("/practice/status").expect(200);
    expect(unavailable.body).toEqual({ enabled: false });
  });

  it("refuses other members, other selected profiles, and other programmes", async () => {
    await request(app).post("/practice/sessions").send({ program_key: "other" }).expect(403);
    vi.stubEnv("VYVA_BRAIN_COACH_VOICE_PILOT_USER_IDS", "different");
    await request(app).post("/voice-token").send({ profileId: member }).expect(403);
    vi.stubEnv("VYVA_BRAIN_COACH_VOICE_PILOT_USER_IDS", member);
    vi.mocked(getActiveProfileContext).mockResolvedValue(
      { profileId: "other", role: "elder" } as Awaited<ReturnType<typeof getActiveProfileContext>>,
    );
    await request(app).post("/practice/offer").send({ profileId: member, sdp: "v=0" }).expect(403);
    expect(openStudioVoice).not.toHaveBeenCalled();
  });
  it("uses the existing Studio broker for a valid offer and returns only the answer SDP", async () => {
    vi.mocked(openStudioVoice).mockResolvedValue({ sdp: "v=0 answer", agent: "vyva-brain-coach" });
    await request(app).post("/practice/offer").send({ profileId: member, sdp: "wrong" }).expect(400);
    const reply = await request(app).post("/practice/offer").send({ profileId: member, sdp: "v=0 offer" }).expect(200);
    expect(reply.body).toEqual({ sdp: "v=0 answer" });
    expect(openStudioVoice).toHaveBeenCalledTimes(1);
  });
  it("permits every allowlisted programme and refuses the rest", async () => {
    const start = vi.spyOn(VoiceSessions.prototype, "start")
      .mockResolvedValue({ session: {}, step: null } as Awaited<ReturnType<VoiceSessions["start"]>>);
    vi.stubEnv("BRAIN_COACH_VOICE_PROGRAM_KEYS", `${de}, ${es}`);
    poolQuery.mockResolvedValue({ rows: [{ program_key: de }] });

    const status = await request(app).get("/practice/status").expect(200);
    expect(status.body.practicePrograms).toEqual([de, es]);
    // The default key is the first entry, so a client that reads only
    // practiceProgram still launches something valid.
    expect(status.body.practiceProgram).toBe(de);

    await request(app).post("/practice/sessions").send({ program_key: de }).expect(200);
    await request(app).post("/practice/sessions").send({ program_key: es }).expect(200);
    expect(start).toHaveBeenCalledTimes(2);

    // The programme the singular variable names is NOT permitted once the
    // allowlist is set: KEYS replaces KEY rather than extending it.
    await request(app).post("/practice/sessions").send({ program_key: program }).expect(403);
    await request(app).post("/practice/sessions").send({ program_key: "voice_practice_fr_v1" }).expect(403);
    await request(app).post("/practice/sessions").send({}).expect(403);
    expect(start).toHaveBeenCalledTimes(2);

    // Launch honours a named allowlisted key and refuses an unlisted one.
    const launch = await request(app).post("/voice-token").send({ program_key: es }).expect(200);
    expect(launch.body.program_key).toBe(es);
    const unspecified = await request(app).post("/voice-token").send({}).expect(200);
    expect(unspecified.body.program_key).toBe(de);
    await request(app).post("/voice-token").send({ program_key: "voice_practice_fr_v1" }).expect(403);
    await request(app).post("/voice-token").send({ program_key: 7 }).expect(403);
  });

  it("defaults voice launch to the member's active allowlisted programme", async () => {
    vi.stubEnv("BRAIN_COACH_VOICE_PROGRAM_KEYS", `${program},${de},${es}`);
    poolQuery.mockResolvedValue({ rows: [{ program_key: de }] });

    const status = await request(app).get("/practice/status").expect(200);
    expect(status.body.practicePrograms).toEqual([program, de, es]);
    expect(status.body.practiceProgram).toBe(de);

    const launch = await request(app).post("/voice-token").send({}).expect(200);
    expect(launch.body).toEqual({ provider: "studio", program_key: de, profile_id: member });
  });

  it("uses the singular programme variable only when the plural one is undefined", () => {
    // Unchanged deployment: only BRAIN_COACH_VOICE_PROGRAM_KEY is set.
    expect(practicePrograms(member, process.env)).toEqual([program]);
    // Explicitly undefined is the same thing, not a special case.
    vi.stubEnv("BRAIN_COACH_VOICE_PROGRAM_KEYS", undefined);
    expect(practicePrograms(member, process.env)).toEqual([program]);

    vi.stubEnv("BRAIN_COACH_VOICE_PROGRAM_KEYS", `  ${de} , ${es} ,${de},`);
    // Whitespace trimmed, duplicates collapsed, empty entries dropped.
    expect(practicePrograms(member, process.env)).toEqual([de, es]);

    vi.stubEnv("BRAIN_COACH_VOICE_PROGRAM_KEYS", `not a key!, ${es}`);
    // A malformed entry is dropped without disabling the valid one.
    expect(practicePrograms(member, process.env)).toEqual([es]);

    // The operator cap bounds what reaches the /status payload.
    vi.stubEnv("BRAIN_COACH_VOICE_PROGRAM_KEYS", Array.from({ length: 30 }, (_, i) => `p_${i}`).join(","));
    expect(practicePrograms(member, process.env)).toHaveLength(20);
  });

  it("never exposes the legacy singular programme through a defined-but-empty allowlist", async () => {
    const start = vi.spyOn(VoiceSessions.prototype, "start")
      .mockResolvedValue({ session: {}, step: null } as Awaited<ReturnType<VoiceSessions["start"]>>);
    // The singular variable still names a real programme throughout.
    expect(process.env.BRAIN_COACH_VOICE_PROGRAM_KEY).toBe(program);

    // An operator who clears the allowlist means "closed", not "fall back".
    for (const blank of ["", " ", "\t\n", ",", " , , ", "!!!,???", "a b, c/d"]) {
      vi.stubEnv("BRAIN_COACH_VOICE_PROGRAM_KEYS", blank);
      expect(practicePrograms(member, process.env)).toEqual([]);
      expect(practiceProgram(member, process.env)).toBeUndefined();
    }

    // ...and every protected route is closed with it, including for the
    // programme the singular variable names.
    vi.stubEnv("BRAIN_COACH_VOICE_PROGRAM_KEYS", "");
    const status = await request(app).get("/practice/status").expect(200);
    expect(status.body).toEqual({ enabled: false });
    await request(app).post("/practice/sessions").send({ program_key: program }).expect(403);
    await request(app).post("/practice/sessions").send({ program_key: de }).expect(403);
    await request(app).post("/practice/sessions").send({}).expect(403);
    await request(app).post("/practice/offer").send({ profileId: member, sdp: "v=0 offer" }).expect(403);
    expect(start).not.toHaveBeenCalled();
    expect(openStudioVoice).not.toHaveBeenCalled();

    // /voice-token falls through to the legacy handler rather than serving the
    // singular key off the back of a cleared allowlist.
    const launch = await request(app).post("/voice-token").send({ program_key: program });
    expect(launch.body.program_key).not.toBe(program);
  });

  it("still requires the provider, the production coach and pilot membership", async () => {
    vi.stubEnv("BRAIN_COACH_VOICE_PROGRAM_KEYS", `${de},${es}`);
    expect(practicePrograms(member, process.env)).toEqual([de, es]);

    vi.stubEnv("BRAIN_COACH_VOICE_PROVIDER", "stub");
    expect(practicePrograms(member, process.env)).toEqual([]);
    await request(app).post("/practice/sessions").send({ program_key: de }).expect(403);
    vi.stubEnv("BRAIN_COACH_VOICE_PROVIDER", "openai");

    vi.stubEnv("VYVA_BRAIN_COACH_PRODUCT_TOKEN", "too-short");
    expect(practicePrograms(member, process.env)).toEqual([]);
    await request(app).post("/practice/sessions").send({ program_key: de }).expect(403);
    vi.stubEnv("VYVA_BRAIN_COACH_PRODUCT_TOKEN", "test".repeat(12));

    vi.stubEnv("VERCEL_ENV", "preview");
    expect(practicePrograms(member, process.env)).toEqual([]);
    vi.stubEnv("VERCEL_ENV", "production");

    vi.stubEnv("VYVA_BRAIN_COACH_VOICE_PILOT_USER_IDS", "someone-else");
    expect(practicePrograms(member, process.env)).toEqual([]);
    await request(app).post("/practice/sessions").send({ program_key: de }).expect(403);

    // An empty pilot list must not let an empty profile id through.
    vi.stubEnv("VYVA_BRAIN_COACH_VOICE_PILOT_USER_IDS", "");
    expect(practicePrograms("", process.env)).toEqual([]);
  });

  it("derives synthetic status on the server for every new session", async () => {
    const start = vi.spyOn(VoiceSessions.prototype, "start").mockResolvedValue({ session: {}, step: null } as Awaited<ReturnType<VoiceSessions["start"]>>);
    vi.stubEnv("BRAIN_COACH_VOICE_QA_USER_IDS", member);
    await request(app).post("/practice/sessions").send({ program_key: program }).expect(200);
    expect(start.mock.lastCall?.[2]).toBe(true);
    vi.stubEnv("BRAIN_COACH_VOICE_QA_USER_IDS", "");
    await request(app).post("/practice/sessions").send({ program_key: program, is_synthetic: true }).expect(200);
    expect(start.mock.lastCall?.[2]).toBe(false);
  });
});
