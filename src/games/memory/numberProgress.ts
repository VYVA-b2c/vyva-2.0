import { earnedStages, recallRows } from "./wordRecallProgress";
import { getNumberMemoryRoundSpecs } from "./numberMemoryData";
import type { GameResult } from "./types";

export const forwardVersion = "number_memory_forward_v1";

export function numberProgress(owner: string, rows: GameResult[]) {
  const history = recallRows(owner, rows, "number_memory");
  const progress = earnedStages(
    [...history].reverse(),
    { first: 3, last: 8, rounds: 3 },
    (r) => {
      const m = r.metadata;
      if (m?.roundVersion !== forwardVersion) {
        // Preserve the longest earned forward span, never a partial streak.
        const legacy =
          (m?.roundVersion === "number_memory_v2" || m?.roundVersion == null) &&
          /^number_memory-l\d+-v\d+$/.test(r.variantId);
        const passed = r.accuracy >= 80 && (m?.levelPassed ?? (m?.roundVersion !== "number_memory_v2"));
        const level = legacy
          ? Math.min(30, r.level + Number(passed === true))
          : 1;
        const floor = Math.max(
          ...getNumberMemoryRoundSpecs(level)
            .filter((s) => s.mode === "forward")
            .map((s) => s.length),
          level > 10 ? 7 : 3,
        );
        return { stage: 3, floor, passed: null };
      }
      const stage = r.level + 2;
      if (stage > 8 || m.totalDigitCount !== stage)
        return { stage: 3, floor: 3, passed: null };
      return {
        stage,
        floor: stage,
        passed:
          r.mistakes === 0 && r.accuracy === 100 && m.exactRoundCount === 1,
      };
    },
  );
  return { ...progress, history };
}

export function nextDigits(length: number, recent: string[]) {
  const space = 9 * 10 ** (length - 1);
  const initial = Math.floor(Math.random() * space);
  const seen = new Set(recent.slice(0, 100));
  for (let offset = 0; offset < space; offset++) {
    const d = String(space / 9 + ((initial + offset * 7919) % space));
    if (
      !seen.has(d) &&
      !/(\d)\1/.test(d) &&
      !"01234567890123456789".includes(d) &&
      !"98765432109876543210".includes(d)
    )
      return d;
  }
  throw Error("No available number");
}
