import { asArray, asFiniteNumber, asObject, pct, unscoreable } from "./types.js";
import type { ActivityScorer } from "./types.js";

/**
 * Prospective memory. Two things happen at once and both are in the payload,
 * so both are scoreable from served content:
 *
 *   filler_stream:      [{ type, value, matches_rule }]   the ongoing task
 *   intentions:         [{ type: "time", target_delay_seconds, tolerance_seconds }]
 *   ongoing_task_rule:  "shape_circle"
 *
 * `matches_rule` is precomputed per filler item, so the server knows exactly
 * which items the member should have responded to.
 *
 * Response contract:
 *   {
 *     ongoing_taps: [2, 5, 9],                                  filler indices tapped
 *     intention_fires: [{ intention_index: 0, at_seconds: 41 }]
 *   }
 *
 * Accuracy is the prospective-memory hits over intentions set — that is the
 * construct the activity measures. The ongoing task guards against someone
 * sitting still and firing one intention: ignoring it entirely would score a
 * blank round as perfect. It enters `score`, not `accuracyPct`.
 */
export const scoreRememberLater: ActivityScorer = (input, raw) => {
  const filler = asArray(input.payload.filler_stream);
  const intentions = asArray(input.payload.intentions);
  if (!filler?.length) return unscoreable("served payload has no filler_stream");
  if (!intentions?.length) return unscoreable("served payload has no intentions");

  const response = asObject(raw);
  if (!response) return unscoreable("response is not an object");

  // --- prospective memory: did each intention fire inside its window
  const fires = asArray(response.intention_fires) ?? [];
  let hits = 0;
  intentions.forEach((entry, index) => {
    const intention = asObject(entry);
    const target = asFiniteNumber(intention?.target_delay_seconds);
    const tolerance = asFiniteNumber(intention?.tolerance_seconds) ?? 0;
    if (target === null) return;
    const matched = fires.some((fireEntry) => {
      const fire = asObject(fireEntry);
      if (asFiniteNumber(fire?.intention_index) !== index) return false;
      const at = asFiniteNumber(fire?.at_seconds);
      return at !== null && Math.abs(at - target) <= tolerance;
    });
    if (matched) hits += 1;
  });
  const accuracyPct = pct(hits, intentions.length);

  // --- ongoing task: taps on items whose matches_rule is true, minus false alarms
  const expected = new Set<number>();
  filler.forEach((entry, index) => {
    if (asObject(entry)?.matches_rule === true) expected.add(index);
  });
  const taps = new Set(
    (asArray(response.ongoing_taps) ?? [])
      .map((tap) => asFiniteNumber(tap))
      .filter((tap): tap is number => tap !== null && tap >= 0 && tap < filler.length),
  );
  let ongoingPct: number | null = null;
  if (expected.size) {
    let correct = 0;
    let falseAlarms = 0;
    for (const tap of taps) (expected.has(tap) ? (correct += 1) : (falseAlarms += 1));
    ongoingPct = pct(Math.max(0, correct - falseAlarms), expected.size);
  }

  const score = ongoingPct === null
    ? accuracyPct
    : Math.round(((accuracyPct * 0.7) + (ongoingPct * 0.3)) * 100) / 100;

  return { accuracyPct, score };
};
