import { asArray, asFiniteNumber, asObject, pct, unscoreable } from "./types.js";
import type { ActivityScorer } from "./types.js";

/**
 * Payload: `{ nodes: [{ x, y, label }] }`, already in the order they must be
 * tapped. Trail Making: the member joins the nodes in sequence.
 *
 * Response contract:
 *   { taps: ["1", "2", "4", ...], completion_time_ms?: number }
 *
 * `taps` is the labels tapped, in the order tapped. Accuracy is how far into
 * the expected sequence the member got without a misstep, over the number of
 * nodes served. A wrong tap ends the run — that is what the paradigm measures,
 * and counting later correct taps after an error would reward guessing.
 */
export const scoreNumberTrails: ActivityScorer = (input, raw) => {
  const nodes = asArray(input.payload.nodes);
  if (!nodes?.length) return unscoreable("served payload has no nodes");

  const expected: string[] = [];
  for (const node of nodes) {
    const label = asObject(node)?.label;
    if (typeof label !== "string") return unscoreable("served node is missing its label");
    expected.push(label);
  }

  const response = asObject(raw);
  if (!response) return unscoreable("response is not an object");
  const taps = asArray(response.taps);
  if (!taps) return unscoreable("response has no taps array");

  let reached = 0;
  for (const tap of taps) {
    const label = typeof tap === "string" ? tap : asFiniteNumber(tap) !== null ? String(tap) : null;
    if (label === null) break;
    if (label !== expected[reached]) break;
    reached += 1;
    if (reached === expected.length) break;
  }

  const accuracyPct = pct(reached, expected.length);

  // Trail Making is a timed paradigm, so speed belongs in the record — but in
  // `score`, never in `accuracyPct`, and the leveller reads only accuracy.
  //
  // Rule, stated as product-design rationale rather than a published norm: at
  // or under the level's par time the score is the accuracy; over par it is
  // reduced in proportion to the overrun, and never below half the accuracy.
  // A member who is slow but correct still scores well.
  const elapsedMs = asFiniteNumber(response.completion_time_ms);
  const parSeconds = asFiniteNumber(input.params.par_time_seconds);
  let score = accuracyPct;
  if (elapsedMs !== null && elapsedMs > 0 && parSeconds !== null && parSeconds > 0) {
    const ratio = (parSeconds * 1000) / elapsedMs;
    const speedFactor = Math.min(1, Math.max(0.5, ratio));
    score = Math.round(accuracyPct * speedFactor * 100) / 100;
  }

  return { accuracyPct, score };
};
