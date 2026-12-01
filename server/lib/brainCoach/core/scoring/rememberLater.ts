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
 *     ongoing_taps: [2, 5, 9],                   filler indices tapped
 *     intention_fires: [
 *       { intention_index: 0, at_seconds: 41 },       a time intention
 *       { intention_index: 1, at_filler_index: 13 }   an event intention
 *     ]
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
  //
  // Two kinds exist in the content, in equal numbers — 320 time and 320 event
  // across bc_content_items, checked 30 Nov 2026:
  //
  //   { type: "time",  target_delay_seconds: 43, tolerance_seconds: 8 }
  //   { type: "event", cue_position_index: 12, response_window_items: 4, cue_icon: "key" }
  //
  // An intention this scorer cannot judge is left OUT of the denominator
  // rather than counted a miss. Counting it against the member would score a
  // perfectly played round at 0% and push their memory level down for a gap in
  // our own coverage.
  const fires = asArray(response.intention_fires) ?? [];
  const firesFor = (index: number) =>
    fires.map((entry) => asObject(entry)).filter((fire) => fire && asFiniteNumber(fire.intention_index) === index);

  let hits = 0;
  let judgeable = 0;
  intentions.forEach((entry, index) => {
    const intention = asObject(entry);
    if (!intention) return;

    const target = asFiniteNumber(intention.target_delay_seconds);
    if (target !== null) {
      const tolerance = asFiniteNumber(intention.tolerance_seconds) ?? 0;
      judgeable += 1;
      const matched = firesFor(index).some((fire) => {
        const at = asFiniteNumber(fire!.at_seconds);
        return at !== null && Math.abs(at - target) <= tolerance;
      });
      if (matched) hits += 1;
      return;
    }

    const cueIndex = asFiniteNumber(intention.cue_position_index);
    if (cueIndex !== null) {
      // The window is the cue item and the items that follow it: acting before
      // the cue appears is not remembering, it is guessing.
      const windowItems = asFiniteNumber(intention.response_window_items) ?? 0;
      judgeable += 1;
      const matched = firesFor(index).some((fire) => {
        const at = asFiniteNumber(fire!.at_filler_index);
        return at !== null && at >= cueIndex && at <= cueIndex + windowItems;
      });
      if (matched) hits += 1;
    }
  });

  if (!judgeable) return unscoreable("no served intention carries a time target or a cue position");
  const accuracyPct = pct(hits, judgeable);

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
    for (const tap of taps) {
      if (expected.has(tap)) correct += 1;
      else falseAlarms += 1;
    }
    ongoingPct = pct(Math.max(0, correct - falseAlarms), expected.size);
  }

  const score = ongoingPct === null
    ? accuracyPct
    : Math.round(((accuracyPct * 0.7) + (ongoingPct * 0.3)) * 100) / 100;

  return { accuracyPct, score };
};
