import { earnedStages, recallRows } from "./wordRecallProgress";
import type { GameResult } from "./types";
import { getVisualMemoryDifficulty } from "./visualMemoryJourney";

export const pairsByStage = [0, 3, 4, 5, 6, 8];
const legacyLevels = [0, 1, 2, 4, 6, 10];
export function stageOf(level: number) {
  const pairs = getVisualMemoryDifficulty(level).pairCount;
  return pairsByStage.findIndex((n) => n >= pairs);
}
export function qualifies(pairs: number, misses: number) {
  return Number.isInteger(misses) && misses >= 0 && misses < pairs;
}
export function visualProgress(owner: string, rows: GameResult[]) {
  const history = recallRows(owner, rows, "memory_match");
  const progress = earnedStages(
    [...history].reverse(),
    { first: 1, last: 5, rounds: 3 },
    (r) => {
      const stage = stageOf(r.level);
      if (r.metadata?.visualVersion !== 1)
        return {
          stage,
          floor: stageOf(Math.min(40, r.level + 1)),
          passed: null,
        };
      const pairs = pairsByStage[stage];
      return {
        stage,
        floor: stage,
        passed:
          r.metadata.pairs === pairs &&
          r.metadata.attempts === pairs + r.mistakes &&
          qualifies(pairs, r.mistakes),
      };
    },
  );
  return { ...progress, history };
}
export function visualLevel(history: GameResult[], stage: number) {
  if (stage !== 5) return legacyLevels[stage];
  // Keep advanced themes already earned on the original journey.
  return history.reduce(
    (level, row) =>
      Math.max(
        level,
        Math.min(40, row.level + Number(row.metadata?.visualVersion !== 1)),
      ),
    10,
  );
}
