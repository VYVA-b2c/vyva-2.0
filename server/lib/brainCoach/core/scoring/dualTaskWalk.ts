import { asArray, asFiniteNumber, asObject, pct, unscoreable } from "./types.js";
import type { ActivityScorer } from "./types.js";

/**
 * Divided attention. Two tasks run at once and the payload carries both answer
 * keys:
 *
 *   start_number:     114
 *   expected_answers: [107, 100, 93, 86, 79]   serial sevens
 *   symbol_stream:    ["●","★","★", …]
 *   match_indices:    [2, 4, 9, 14]            where a symbol repeats
 *
 * Response contract:
 *   { serial_answers: [107, 100, …], match_taps: [2, 4, …] }
 *
 * Accuracy is the mean of the two sub-tasks, equally weighted. The paradigm is
 * about holding both at once, so neither is the primary measure and weighting
 * one over the other would be an invention. Both denominators come from the
 * payload.
 */
export const scoreDualTaskWalk: ActivityScorer = (input, raw) => {
  const expected = asArray(input.payload.expected_answers);
  const matchIndices = asArray(input.payload.match_indices);
  const stream = asArray(input.payload.symbol_stream);
  if (!expected?.length && !matchIndices?.length) {
    return unscoreable("served payload has neither expected_answers nor match_indices");
  }

  const response = asObject(raw);
  if (!response) return unscoreable("response is not an object");
  const serialAnswers = asArray(response.serial_answers);
  const matchTaps = asArray(response.match_taps);
  if (!serialAnswers && !matchTaps) {
    return unscoreable("response has neither serial_answers nor match_taps");
  }

  const parts: number[] = [];

  // --- serial sevens, compared position by position
  if (expected?.length) {
    let correct = 0;
    expected.forEach((value, index) => {
      const want = asFiniteNumber(value);
      const got = asFiniteNumber(serialAnswers?.[index]);
      if (want !== null && got !== null && want === got) correct += 1;
    });
    parts.push(pct(correct, expected.length));
  }

  // --- repeat detection, hits minus false alarms over the repeats served
  if (matchIndices?.length) {
    const wanted = new Set(
      matchIndices.map((value) => asFiniteNumber(value)).filter((value): value is number => value !== null),
    );
    const bound = stream?.length ?? Number.MAX_SAFE_INTEGER;
    const taps = new Set(
      (matchTaps ?? [])
        .map((value) => asFiniteNumber(value))
        .filter((value): value is number => value !== null && value >= 0 && value < bound),
    );
    let hits = 0;
    let falseAlarms = 0;
    for (const tap of taps) {
      if (wanted.has(tap)) hits += 1;
      else falseAlarms += 1;
    }
    parts.push(pct(Math.max(0, hits - falseAlarms), wanted.size));
  }

  const accuracyPct = Math.round((parts.reduce((sum, value) => sum + value, 0) / parts.length) * 100) / 100;
  return { accuracyPct, score: accuracyPct };
};
