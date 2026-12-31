import { describe, expect, it, vi, afterEach } from "vitest";
import {
  connectionsProgress,
  connectionsVersion,
  createPlans,
} from "./connectionsProgress";
import { createConnectionsJournal } from "./wordRecallJournal";
import type { GameResult } from "./types";
const owner = "synthetic-a";
function row(i: number, level = 1, pass = true): GameResult {
  return {
    userId: owner,
    clientResultId: "round-" + i,
    variantId: "v" + i,
    gameType: "association_memory",
    language: "fr",
    cognitiveDomain: "associative_memory",
    level,
    completedAt: new Date(100000 + i * 2000).toISOString(),
    durationSeconds: 10,
    accuracy: pass ? 100 : 67,
    score: pass ? 100 : 67,
    mistakes: pass ? 0 : 1,
    metadata: {
      roundVersion: connectionsVersion,
      questionCount: 3,
      associationCount: 3,
      correctCount: pass ? 3 : 2,
    },
  };
}
describe("Connections streak", () => {
  it("preserves old unlocks without awarding streaks", () => {
    for (const [level, earned] of [
      [1, 1],
      [2, 2],
      [5, 3],
      [10, 4],
      [15, 5],
      [20, 5],
    ]) {
      const old = {
        ...row(1, level),
        accuracy: 80,
        metadata: { roundVersion: "connections_v2" },
      };
      const p = connectionsProgress(owner, [
        old,
        { ...old, userId: "other", level: 20 },
      ]);
      expect(p.unlocked).toBe(earned);
      expect(p.counts[earned]).toBe(0);
    }
  });
  it("counts unique completions in play order and keeps the earned floor", () => {
    const first = [
      row(1),
      row(2),
      row(2),
      { ...row(3), abandoned: true },
      { ...row(4), userId: "other" },
    ];
    expect(connectionsProgress(owner, first).counts[1]).toBe(2);
    const miss = row(5, 1, false);
    const results = [...first, miss, row(6), miss, row(7)];
    expect(connectionsProgress(owner, results.reverse()).unlocked).toBe(1);
    expect(
      connectionsProgress(owner, [...results, row(8), row(9, 1, false)])
        .unlocked,
    ).toBe(2);
  });
  it("keeps the most recent 48 boards fresh even with fixed randomness", () => {
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    try {
      const recent: string[] = [];
      for (let i = 0; i < 49; i++) {
        const plans = createPlans(1, "en", recent);
        expect(recent).not.toContain(plans.signature);
        recent.unshift(plans.signature);
      }
    } finally {
      random.mockRestore();
    }
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });
  it("retains a pending save on restart and reconciles a late acknowledgement once", async () => {
    let session: Record<string, unknown> | undefined;
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      if (url === "/api/auth/me") return Response.json({ id: owner });
      if (url.startsWith("/api/games/history"))
        return Response.json({ sessions: session ? [session] : [] });
      session = { ...JSON.parse(String(init.body)), userId: owner };
      throw Error("lost acknowledgement");
    });
    const a = createConnectionsJournal(owner, () => {});
    a.record(row(1));
    await a.flush();
    a.stop();
    const b = createConnectionsJournal(owner, () => {});
    expect(b.snapshot().pending).toBe(1);
    expect(b.snapshot().counts[1]).toBe(1);
    expect(
      createConnectionsJournal("other", () => {}).snapshot().counts[1],
    ).toBe(0);
    await b.refresh();
    expect(b.snapshot().pending).toBe(0);
    expect(b.snapshot().counts[1]).toBe(1);
    b.stop();
  });
});
