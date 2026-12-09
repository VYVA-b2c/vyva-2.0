import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getActiveProfileContext } from "../lib/profileAccess.js";
import brainCoach from "./brainCoach.js";

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  getMemberContext: vi.fn(),
}));

vi.mock("../db.js", () => ({ pool: { query: mocks.query } }));
vi.mock("../lib/profileAccess.js", () => ({ getActiveProfileContext: vi.fn() }));
vi.mock("../lib/brainCoach/index.js", () => ({
  createBrainCoachEngine: () => ({
    programs: [{ key: "memory_and_focus", needsScreen: true }],
    storage: { getMemberContext: mocks.getMemberContext },
    sessionRunner: {},
  }),
}));
vi.mock("../lib/brainCoach/voiceSessions.js", () => ({
  VoiceSessionError: class VoiceSessionError extends Error {},
  VoiceSessions: class VoiceSessions {},
}));
vi.mock("../lib/brainCoach/dashboard/events.js", () => ({
  ingestMemberEvent: vi.fn(),
  validateMemberEvent: vi.fn(),
}));
vi.mock("./brainCoachPractice.js", async () => {
  const { Router } = await import("express");
  return {
    practiceRouter: Router(),
    practiceProgram: () => undefined,
    requireVoicePractice: (_req: express.Request, _res: express.Response, next: express.NextFunction) => next(),
    launchVoicePractice: (_req: express.Request, res: express.Response) => res.sendStatus(501),
  };
});

const member = "member-1";
const enrollment = {
  id: "11111111-1111-4111-8111-111111111111",
  program_key: "memory_and_focus",
  state: "active",
  sessions_completed: 0,
  started_at: new Date("2026-12-09T12:00:00.000Z"),
  name: "Memory and Focus",
  sessions_week: 4,
  session_target: 32,
  minutes: 7,
};

const app = express();
app.use(express.json(), (req, _res, next) => {
  Object.assign(req, { user: { id: member } });
  next();
});
app.use(brainCoach);

describe("Brain Coach self-enrollment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getActiveProfileContext).mockResolvedValue({
      accountUserId: member,
      profileId: member,
      role: "elder",
      profileCount: 1,
      needsProfileSetup: false,
      needsProfileSelection: false,
    });
    mocks.getMemberContext.mockResolvedValue({ profileId: member, language: "en", hasScreen: true });
  });

  it("returns the signed-in member's active enrollment", async () => {
    mocks.query.mockResolvedValueOnce({ rows: [enrollment], rowCount: 1 });

    const response = await request(app).get("/enrollment").expect(200);

    expect(response.body).toMatchObject({ self_enrollable: true, enrollment: { program_key: "memory_and_focus" } });
    expect(mocks.query).toHaveBeenCalledWith(expect.stringContaining("mp.profile_id = $1"), [member]);
  });

  it("creates one self-enrollment and treats a retry as success", async () => {
    mocks.query
      .mockResolvedValueOnce({ rows: [{ "?column?": 1 }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ id: enrollment.id }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [enrollment], rowCount: 1 });

    const created = await request(app).post("/enrollment").send({ program_key: "memory_and_focus" }).expect(201);
    expect(created.body.enrollment.program_key).toBe("memory_and_focus");
    expect(mocks.query.mock.calls[1]?.[0]).toContain("assigned_by");

    mocks.query.mockReset();
    mocks.query
      .mockResolvedValueOnce({ rows: [{ "?column?": 1 }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 })
      .mockResolvedValueOnce({ rows: [enrollment], rowCount: 1 });
    await request(app).post("/enrollment").send({ program_key: "memory_and_focus" }).expect(200);
  });

  it("does not enroll a caregiver-selected or different profile", async () => {
    vi.mocked(getActiveProfileContext).mockResolvedValue({
      accountUserId: member,
      profileId: "care-recipient",
      role: "family",
      profileCount: 1,
      needsProfileSetup: false,
      needsProfileSelection: false,
    });

    const status = await request(app).get("/enrollment").expect(200);
    expect(status.body).toEqual({ enrollment: null, self_enrollable: false });
    await request(app).post("/enrollment").send({ program_key: "memory_and_focus" }).expect(403);
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it("rejects programs outside the member self-enrollment allowlist", async () => {
    await request(app).post("/enrollment").send({ program_key: "calm_and_clear" }).expect(404);
    expect(mocks.query).not.toHaveBeenCalled();
  });
});
