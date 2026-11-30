import { asArray, asFiniteNumber, asObject, pct, unscoreable } from "./types.js";
import type { ActivityScorer } from "./types.js";

/**
 * Payload: `{ nodes: [{ x, y, label }] }`, already in the order they must be
 * tapped. Trail Making: the member joins the nodes in sequence.
 *
 * Response contract:
 *   { taps: [0, 1, 3, ...], completion_time_ms?: number }
 *
 * `taps` is the INDEX of each node tapped, in the order tapped — a position in
 * the served `nodes` array, not the text on the node.
 *
 * It has to be the index, because what the member sees is not what the payload
 * stores. `buildTrailLabels()` in the client derives the visible label from the
 * level's `trail_type` and the node's position: numeric trails show 1, 2, 3,
 * while `alternating` trails (Trail Making B, levels 3 to 5) show 1, A, 2, B,
 * 3, C. The payload labels every node numerically regardless. Matching the
 * text would therefore score every alternating trail at one correct tap out of
 * fifteen or more, however well it was played, and the leveller would drive
 * the member's focus level down for it.
 *
 * Accuracy is how far into the sequence the member got without a misstep, over
 * the number of nodes served. A wrong tap ends the run — that is what the
 * paradigm measures, and counting later correct taps would reward guessing.
 */
export const scoreNumberTrails: ActivityScorer = (input, raw) => {
  const nodes = asArray(input.payload.nodes);
  if (!nodes?.length) return unscoreable("served payload has no nodes");

  const response = asObject(raw);
  if (!response) return unscoreable("response is not an object");
  const taps = asArray(response.taps);
  if (!taps) return unscoreable("response has no taps array");

  // The expected sequence is simply the served order, so the rendered label
  // stays cosmetic and alternating trails need no special case.
  let reached = 0;
  for (const tap of taps) {
    const index = asFiniteNumber(tap);
    if (index === null || index !== reached) break;
    reached += 1;
    if (reached === nodes.length) break;
  }

  const accuracyPct = pct(reached, nodes.length);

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
