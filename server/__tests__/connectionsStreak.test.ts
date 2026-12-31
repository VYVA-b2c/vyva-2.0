import { it, expect, vi, beforeEach } from "vitest";
import type { Request, Response } from "express";
import {
  createCognitiveSessionHandler,
  cognitiveSessionHistoryHandler,
} from "../routes/games";
const fake = vi.hoisted(() => ({ select: vi.fn(), insert: vi.fn() }));
vi.mock("../db.js", () => ({ db: fake, pool: {} }));
const user = { id: "synthetic" };
const row = {
  id: "50e87bdd-9b06-4a46-85e0-59db451dda09",
  userId: user.id,
  activityType: "association_memory",
  domain: "associative_memory",
  source: "memory_game",
  language: "es",
  difficulty: 2,
  completed: true,
  abandoned: false,
  clientResultId: "round-01",
  accuracyPct: 100,
  playedAt: new Date(),
  metadata: { roundVersion: "connections_streak_v1" },
};
function response() {
  const json = vi.fn(),
    status = vi.fn().mockReturnThis();
  return { json, status } as unknown as Response;
}
beforeEach(() => {
  vi.clearAllMocks();
});
it("returns the original result for a racing retry without updating the daily plan twice", async () => {
  const returning = vi.fn().mockResolvedValue([]),
    onConflictDoNothing = vi.fn(() => ({ returning }));
  fake.insert.mockReturnValue({ values: () => ({ onConflictDoNothing }) });
  fake.select.mockReturnValue({
    from: () => ({ where: () => ({ limit: async () => [row] }) }),
  });
  const res = response();
  await createCognitiveSessionHandler(
    {
      user,
      body: {
        ...row,
        expectedConnectionsOwner: user.id,
        playedAt: row.playedAt.toISOString(),
      },
    } as unknown as Request,
    res,
  );
  expect(onConflictDoNothing).toHaveBeenCalledOnce();
  expect(res.json).toHaveBeenCalledWith({
    session: expect.objectContaining({
      clientResultId: row.clientResultId,
      activityType: row.activityType,
    }),
  });
});
it("paginates connection history and rejects a malformed cursor", async () => {
  const limit = vi
    .fn()
    .mockResolvedValue([row, { ...row, clientResultId: "round-00" }]);
  fake.select.mockReturnValue({
    from: () => ({ where: () => ({ orderBy: () => ({ limit }) }) }),
  });
  const query = {
    activityType: row.activityType,
    family: "memory",
    limit: "1",
  };
  const res = response();
  await cognitiveSessionHistoryHandler(
    { user, query } as unknown as Request,
    res,
  );
  expect(limit).toHaveBeenCalledWith(2);
  expect(res.json).toHaveBeenCalledWith({
    sessions: [expect.objectContaining({ id: row.id })],
    nextCursor: row.id,
  });
  await cognitiveSessionHistoryHandler(
    { user, query: { ...query, cursor: "invalid" } } as unknown as Request,
    res,
  );
  expect(res.status).toHaveBeenCalledWith(400);
});

it("rejects a Connections retry delivered under a different account", async () => {
  const res = response();
  await createCognitiveSessionHandler(
    {
      user,
      body: {
        ...row,
        expectedConnectionsOwner: "other",
        playedAt: row.playedAt.toISOString(),
      },
    } as unknown as Request,
    res,
  );
  expect(res.status).toHaveBeenCalledWith(409);
  expect(fake.insert).not.toHaveBeenCalled();
});
