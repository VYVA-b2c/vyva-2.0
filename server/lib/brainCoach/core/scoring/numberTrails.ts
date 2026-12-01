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
 * the served `nodes` array, not the text on the node, and EVERY tap including
 * the wrong ones. The index rather than the label so that a scorer never has
 * to agree with a client about how a node is rendered: an `alternating` trail
 * (Trail Making B) shows 1, A, 2, B, 3 and a numeric one shows 1, 2, 3, and
 * both arrive here as 0, 1, 2.
 *
 * Scoring, after the paradigm rather than after the UI: in Trail Making the
 * examiner points out a wrong move and the participant carries on from where
 * they were, so an error costs time and is recorded, it does not end the
 * trail. `accuracyPct` is therefore how far through the sequence the member
 * got — a wrong tap is skipped, not fatal — and the errors are derived here
 * from the same trace and spent on `score`.
 *
 * What this buys and what it does not: the expected sequence and the
 * denominator come from the content item the server served, so a client cannot
 * invent a shorter trail or claim nodes it was never given, which is the hole
 * the old self-reported `accuracy_pct` left open. A client that simply omits
 * its wrong taps still looks tidier than it played. Closing that needs the
 * taps timestamped and checked against the step's clock, which is not in 2b.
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
  let errors = 0;
  for (const tap of taps) {
    if (reached === nodes.length) break;
    const index = asFiniteNumber(tap);
    if (index === reached) {
      reached += 1;
      continue;
    }
    // Anything that is not the next node in the sequence — a wrong node, a
    // repeat, an index outside the trail, a non-number.
    errors += 1;
  }

  const accuracyPct = pct(reached, nodes.length);

  // Trail Making is a timed paradigm, so speed belongs in the record — but in
  // `score`, never in `accuracyPct`, and the leveller reads only accuracy.
  //
  // Rule, stated as product-design rationale rather than a published norm: at
  // or under the level's par time the score starts at the accuracy; over par
  // it is reduced in proportion to the overrun, and never below half. Errors
  // cost a tenth of the accuracy each, to the same floor. A member who is slow
  // but correct still scores well.
  const elapsedMs = asFiniteNumber(response.completion_time_ms);
  const parSeconds = asFiniteNumber(input.params.par_time_seconds);
  let factor = 1;
  if (elapsedMs !== null && elapsedMs > 0 && parSeconds !== null && parSeconds > 0) {
    factor = Math.min(1, (parSeconds * 1000) / elapsedMs);
  }
  factor = Math.max(0.5, factor - errors * 0.1);
  const score = Math.round(accuracyPct * factor * 100) / 100;

  return { accuracyPct, score };
};
