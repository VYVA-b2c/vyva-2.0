import { it, expect } from "vitest";
import type { GameResult } from "./types";
import { forwardVersion, nextDigits, numberProgress } from "./numberProgress";

function round(id: number, exact = true): GameResult {
  return {
    gameType: "number_memory",
    cognitiveDomain: "working_memory",
    userId: "test",
    clientResultId: String(id),
    level: 1,
    completedAt: new Date(id * 1000).toISOString(),
    language: "es",
    durationSeconds: 20,
    variantId: "forward-" + id,
    score: exact ? 100 : 67,
    accuracy: exact ? 100 : 67,
    mistakes: exact ? 0 : 1,
    metadata: {
      roundVersion: forwardVersion,
      totalDigitCount: 3,
      exactRoundCount: exact ? 1 : 0,
    },
  };
}
it("keeps historical unlocks without crediting legacy rounds", () => {
  for (const [level, n] of [
    [2, 4],
    [4, 5],
    [7, 6],
    [9, 7],
    [29, 8],
  ]) {
    const row = {
      ...round(1),
      level,
      variantId: "number_memory-l" + level + "-v1",
      metadata: { roundVersion: "number_memory_v2", levelPassed: true },
    };
    const state = numberProgress("test", [row]);
    expect(state.unlocked).toBe(n);
    expect(state.counts[n]).toBe(0);
  }
});
it("only counts unique, completed forward rounds for this account", () => {
  const rows = [
    round(1),
    round(1),
    round(2),
    { ...round(3), userId: "other" },
    { ...round(4), metadata: { ...round(4).metadata, abandoned: true } },
    { ...round(5), metadata: { roundVersion: "other" } },
  ];
  expect(numberProgress("test", rows).counts[3]).toBe(2);
  expect(numberProgress("test", [...rows, round(6, false)]).counts[3]).toBe(0);
  expect(
    numberProgress("test", [...rows, round(6), round(7, false)]).unlocked,
  ).toBe(4);
});
it.each([3, 4, 5, 6, 7, 8])("generates fresh %i-digit challenges", (length) => {
  const recent: string[] = [];
  for (let i = 0; i < 101; i++) {
    const value = nextDigits(length, recent);
    expect(value).toHaveLength(length);
    expect(recent).not.toContain(value);
    recent.unshift(value);
  }
});
it("preserves pre-version unlocks without treating a streak as a legacy pass", async () => {
  const { getRecommendedLevelForGame } = await import("./progressionEngine");
  const legacy = { ...round(1), level: 4, variantId: "number_memory-l4-v1", metadata: {} };
  expect(numberProgress("test", [legacy, round(2)]).unlocked).toBe(5);
  expect(getRecommendedLevelForGame([round(1), round(2)], "number_memory")).toBe(1);
  expect(getRecommendedLevelForGame([legacy, round(2)], "number_memory")).toBe(5);
});
