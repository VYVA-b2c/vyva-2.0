import type { JsonObject } from "./types.js";

function numeric(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

/** Generic count-based accuracy only; activity-specific answer verification stays in 2b. */
export function accuracyFromRaw(raw: unknown): number | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const values = raw as JsonObject;
  const pairs: Array<[string, string]> = [];
  if ("correct" in values && "attempted" in values) pairs.push(["correct", "attempted"]);
  if ("correct_count" in values && "attempted_count" in values) pairs.push(["correct_count", "attempted_count"]);
  if ("correct" in values && "total" in values) pairs.push(["correct", "total"]);

  for (const correctKey of Object.keys(values).filter((key) => key.endsWith("_correct"))) {
    const prefix = correctKey.slice(0, -"_correct".length);
    const attemptsKey = `${prefix}_attempts`;
    const totalKey = `${prefix}_total`;
    if (attemptsKey in values) pairs.push([correctKey, attemptsKey]);
    else if (totalKey in values) pairs.push([correctKey, totalKey]);
  }

  const uniquePairs = [...new Map(pairs.map((pair) => [pair.join("|"), pair])).values()];
  const counts = uniquePairs
    .map(([correctKey, attemptedKey]) => [values[correctKey], values[attemptedKey]] as const)
    .filter((pair): pair is readonly [number, number] => numeric(pair[0]) && numeric(pair[1]) && pair[1] > 0);
  if (counts.length) {
    const attempted = counts.reduce((sum, pair) => sum + pair[1], 0);
    const correct = counts.reduce((sum, pair) => sum + Math.min(pair[0], pair[1]), 0);
    return Math.round((correct / attempted) * 10000) / 100;
  }

  const reported = values.accuracy_pct;
  return numeric(reported) && reported <= 100 ? reported : null;
}
