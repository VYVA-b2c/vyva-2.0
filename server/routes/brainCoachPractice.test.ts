import express from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getActiveProfileContext } from "../lib/profileAccess.js";
import { openStudioVoice } from "../lib/brainCoach/studioClient.js";
import { VoiceSessions } from "../lib/brainCoach/voiceSessions.js";
import brainCoach from "./brainCoach.js";

vi.mock("../lib/profileAccess.js", () => ({ getActiveProfileContext: vi.fn() }));
vi.mock("../lib/brainCoach/studioClient.js", async original => ({
  ...await original<typeof import("../lib/brainCoach/studioClient.js")>(), openStudioVoice: vi.fn(),
}));

const member = "synthetic-member";
const program = "voice_practice_en_v1";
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
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); vi.clearAllMocks(); });

  it("only returns the signed-in member's assigned pilot configuration", async () => {
    const reply = await request(app).post("/voice-token").send({ profileId: member }).expect(200);
    expect(reply.body).toEqual({ provider: "studio", program_key: program, profile_id: member });
    await request(app).post("/voice-token").send({ profileId: "different" }).expect(403);
  });
  it("uses the same Studio session from the existing Brain Coach voice button", async () => {
    const status = await request(app).get("/practice/status").expect(200);
    expect(status.body).toEqual({ enabled: true, profileId: member, practiceProgram: program });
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
