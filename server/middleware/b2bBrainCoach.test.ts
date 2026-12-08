import express from "express";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { b2bBrainCoachProfile, requireB2bBrainCoachService } from "./b2bBrainCoach";

afterEach(() => vi.unstubAllEnvs());

const configure = () => {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("VYVA_B2B_BRAIN_COACH_TOKEN", "s".repeat(40));
  vi.stubEnv("VYVA_BRAIN_COACH_VOICE_PILOT_USER_IDS", "dev-synthetic-voice-practice-v1");
  vi.stubEnv("VYVA_B2B_BRAIN_COACH_PROFILE_MAP", JSON.stringify({
    "workspace-synthetic:person-synthetic": "dev-synthetic-voice-practice-v1",
  }));
};

describe("B2B Brain Coach service boundary", () => {
  it("maps only the explicit synthetic workspace/person pair", () => {
    configure();
    expect(b2bBrainCoachProfile("workspace-synthetic", "person-synthetic")).toBe("dev-synthetic-voice-practice-v1");
    expect(b2bBrainCoachProfile("workspace-synthetic", "real-person")).toBeNull();
  });

  it("injects the mapped profile only for session routes", async () => {
    configure();
    const app = express();
    app.use(requireB2bBrainCoachService);
    app.use((req, res) => res.json({ profile: req.user?.id }));
    const headers = {
      authorization: `Bearer ${"s".repeat(40)}`,
      "x-vyva-b2b-workspace-id": "workspace-synthetic",
      "x-vyva-b2b-person-id": "person-synthetic",
    };
    const allowed = await request(app).post("/sessions").set(headers);
    expect(allowed.status).toBe(200);
    expect(allowed.body.profile).toBe("dev-synthetic-voice-practice-v1");
    expect((await request(app).post("/assignments/activate").set(headers)).status).toBe(404);
  });

  it("fails closed for missing credentials, unmapped people and Production", async () => {
    configure();
    const app = express();
    app.use(requireB2bBrainCoachService);
    app.use((_req, res) => res.sendStatus(204));
    expect((await request(app).post("/sessions")).status).toBe(401);
    expect((await request(app).post("/sessions").set({
      authorization: `Bearer ${"s".repeat(40)}`,
      "x-vyva-b2b-workspace-id": "workspace-synthetic",
      "x-vyva-b2b-person-id": "real-person",
    })).status).toBe(403);
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VERCEL_ENV", "production");
    expect((await request(app).post("/sessions").set({
      authorization: `Bearer ${"s".repeat(40)}`,
      "x-vyva-b2b-workspace-id": "workspace-synthetic",
      "x-vyva-b2b-person-id": "person-synthetic",
    })).status).toBe(403);
  });
});
