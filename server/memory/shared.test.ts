import type { Request, Response as ExpressResponse } from "express";
import { describe, it, beforeEach, afterEach, expect, vi } from "vitest";
import { sharedContext, sharedHandler } from "./shared";

const fake = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("../db.js", () => ({ pool: fake }));
const owner = {
  profile_id: "p",
  user_id: "account",
  memberships: 2,
  role: "elder",
};
const req = (profile = "p", op = "review") =>
  ({
    user: { id: "account", authProvider: "legacy" },
    body: { op },
    is: () => true,
    get: (key: string) =>
      key === "x-vyva-memory-profile" ? profile : undefined,
  }) as unknown as Request;
const response = () => ({
  set: vi.fn(),
  sendStatus: vi.fn(),
  json: vi.fn(),
  status: vi.fn().mockReturnThis(),
});
const fetcher = vi.fn();

describe("verified profile adapter", () => {
  beforeEach(() => {
    vi.stubEnv("VYVA_MEMORY_URL", "https://memory.test");
    vi.stubEnv("VYVA_MEMORY_TOKEN", "service");
    vi.stubGlobal("fetch", fetcher);
    fake.query.mockResolvedValue({ rows: [owner] });
    fetcher.mockImplementation(async () =>
      Response.json({ revision: 2, facts: [{ text: "Brief", cue: "brief" }] }),
    );
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.resetAllMocks();
  });
  it("does not accept an ambiguous profile, a stale profile or development header", async () => {
    expect(await sharedContext(req(""), "companion")).toBeUndefined();
    expect(await sharedContext(req("wrong"), "garden")).toBeUndefined();
    expect(
      await sharedContext(Object.assign(req(), { user: { id: "account" } }), "garden"),
    ).toBeUndefined();
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("rechecks profile and permission before delivery", async () => {
    const s = await sharedContext(req(), "brain_coach");
    expect(s?.cues).toEqual(["brief"]);
    expect(await s?.valid()).toBe(true);
    fake.query.mockResolvedValueOnce({ rows: [] });
    expect(await s?.valid()).toBe(false);
  });
  it("keeps a room free of individual facts", async () => {
    fetcher.mockResolvedValueOnce(
      Response.json({ facts: [{ text: "hidden" }], pace: "gentle" }),
    );
    expect((await sharedContext(req(), "social"))?.text).toBe(
      "Use a gentle pace.",
    );
  });
  it("derives both identity and role from active membership", async () => {
    const request = req("p", "pause"),
      res = response();
    request.body.ctx = { role: "staff", profile: "forged" };
    await sharedHandler(request, res as unknown as ExpressResponse);
    expect(JSON.parse(fetcher.mock.calls[0][1].body).ctx).toMatchObject({
      profile: "p",
      actor: "account",
      role: "self",
    });
    fake.query.mockResolvedValue({ rows: [{ ...owner, role: "family" }] });
    await sharedHandler(request, res as unknown as ExpressResponse);
    expect(res.sendStatus).toHaveBeenCalledWith(403);
  });
  it("returns no personalization during a service outage", async () => {
    fetcher.mockRejectedValueOnce(new Error("offline"));
    expect(await sharedContext(req(), "wellness")).toBeUndefined();
  });
});
