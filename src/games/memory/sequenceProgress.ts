import type { GameResult } from "./types";
import { earnedStages, recallRows } from "./wordRecallProgress";

export const sequenceLevel = (steps: number) => 1 + (steps - 3) * 3;
export const sequenceSize = (level: number) =>
  Math.min(8, 3 + Math.floor((level - 1) / 3));

export function sequenceProgress(owner: string, rows: GameResult[]) {
  const history = recallRows(owner, rows, "sequence_memory");
  const recent: number[] = [];
  const progress = earnedStages(
    [...history].reverse(),
    { first: 3, last: 8, rounds: 3 },
    (row) => {
      const stage = sequenceSize(row.level);
      const meta = row.metadata;
      if (meta?.sequenceVersion !== 1) {
        // Preserve the highest old recommendation based on up to three recent scores.
        recent.unshift(row.accuracy);
        recent.length = Math.min(3, recent.length);
        const advanced =
          recent.reduce((a, b) => a + b, 0) >= 80 * recent.length;
        return {
          stage,
          floor: sequenceSize(row.level + Number(advanced)),
          passed: null,
        };
      }
      const passed =
        meta.steps === stage &&
        meta.correctCount === stage &&
        row.accuracy === 100 &&
        row.score === 100 &&
        row.mistakes === 0;
      return {
        stage,
        floor: stage,
        passed: meta.reverse === true ? null : passed,
      };
    },
  );
  return { ...progress, history };
}

export function freshPattern(
  n: number,
  history: GameResult[],
  previous = "",
  random = Math.random,
) {
  const used = new Set([
    previous,
    ...history
      .filter((r) => r.metadata?.steps === n)
      .slice(0, 12)
      .map((r) => r.metadata?.pattern),
  ]);
  // Enumerate 4 × 3^(n-1) patterns without adjacent repeats, even with a constant RNG.
  const count = 4 * 3 ** (n - 1);
  const start = Math.floor(random() * count);
  for (let offset = 0; offset < count; offset++) {
    let code = (start + offset) % count;
    let pattern = String(code % 4);
    code = Math.floor(code / 4);
    while (pattern.length < n) {
      pattern += String((Number(pattern.at(-1)) + 1 + (code % 3)) % 4);
      code = Math.floor(code / 3);
    }
    if (!used.has(pattern)) return pattern;
  }
  throw Error("No unused sequence");
}
