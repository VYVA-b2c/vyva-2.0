/**
 * What the client may not be told.
 *
 * WHY THIS EXISTS
 *
 * The runner was sending every scoring key in the instrument to the browser.
 * Not rendered on screen, but present in the JSON the page fetches — so
 * devtools, a proxy or the network tab reads it. The sharpest case was
 * `story_recall_delayed`, which sent the story's idea units to the very page
 * asking the member to recall that story without looking back.
 *
 * This is the same bug class as the Brain Coach hard rule — *the engine serves,
 * the client renders* — which has shipped six times there in six disguises and
 * is enforced by `src/games/shared/engineContract.test.tsx`. Cognitive Compass
 * had no equivalent. This module plus its tests is that equivalent.
 *
 * WHERE IT IS APPLIED, AND WHERE IT MUST NOT BE
 *
 * At the **response boundary only**. `cc_session_served_content` pins the task
 * as served, and `scoreWithServedContent` scores from that pin — so the pin
 * must keep the full content. Redacting before the pin is written would delete
 * the scoring key the server itself needs, and every response would score as
 * though the member had been asked nothing.
 *
 * So: build the full task → pin the full task → redact a copy for the client.
 * `runnerTaskFromPin` is deliberately NOT redacted, because it feeds scoring as
 * well as the response.
 *
 * WHY IT IS RECURSIVE
 *
 * `similarities` nests its four items' content one level down, and nothing
 * stops a future task nesting deeper. A key-by-key strip at the top level would
 * have missed the similarities rubric entirely — which is the single largest
 * answer key in the payload.
 */

/**
 * HOW THIS LIST WAS CHECKED FOR COMPLETENESS (8 Dec 2026)
 *
 * A recursive walk of every key at every depth in `cc_item_bank.content`,
 * `cc_task_definitions.content_static` and `cc_rotation_forms.content` — the
 * three sources that can reach the client — against the live database. Two
 * keys were not obvious and were resolved rather than guessed:
 *
 *   * `one` / `two` under `similarities` are nested INSIDE `scoring_rubric`,
 *     so the recursive strip already removes them with their parent. They are
 *     not siblings of `pair`.
 *   * `orientation.items[].expected` is non-null on all 100 rows, but it is a
 *     symbolic resolver token, not an answer: 100 rows hold only 20 distinct
 *     values, every one matching `^[a-z][a-z0-9_]*$` with no spaces or digits.
 *     The real answer is derived at scoring time from `context.now`,
 *     `timezone` and the member profile, so there is nothing to withhold.
 *
 * `cc_task_definitions.scoring_config` is NOT in that set: `runnerTaskBase`
 * omits it, so `letter_examples_*`, `category_examples` and
 * `target_time_options` never leave the server by this path. The route test
 * asserts that rather than assuming it.
 */

/** Keys that carry a scoring key or the full stimulus space. Never sent. */
export const SCORER_OWNED_CONTENT_KEYS = [
  "idea_units",               // story recall: the scoring key, immediate and delayed
  "abstract_answer_examples", // similarities: the scored answer
  "concrete_answer_examples", // similarities: the partially-scored answer
  "scoring_rubric",           // similarities: how both are scored
  "acceptable_responses_reference", // semantic fluency: the validity list
  "target_times",             // clock: all four options; only `target_time` is served
  "target_time_options",      // clock: the same four under another name
] as const;

/**
 * Known gap, deliberately still sent — see the tripwire test.
 *
 * `digit_span` is not a selection but an adaptive ladder: a correct answer
 * moves to the next longer length, and a wrong one retries the same length
 * using the *second* sequence. Both sequences per length are therefore in use,
 * so a stable per-session pick of one-per-length would change the measurement
 * rather than just the payload. Bounding it to a single trial needs stepwise
 * serving — the client posts an answer, the server verifies it against the pin
 * and returns the next sequence — which is a protocol change, split out as
 * Stage 0b.
 *
 * Until then all 28 sequences still reach the browser. This list exists so that
 * nobody reads the redaction above and concludes digit span is covered.
 */
export const DEFERRED_SCORER_OWNED_CONTENT_KEYS = [
  "forward_trials",
  "backward_trials",
] as const;

const DENIED = new Set<string>(SCORER_OWNED_CONTENT_KEYS);

/**
 * A deep copy with every denied key removed, at any depth.
 *
 * Non-mutating on purpose. The same task objects are handed to
 * `pinServedContent`, and a mutating redactor would depend on the pin having
 * already been written — true today, and exactly the kind of ordering
 * assumption that breaks silently when someone reorders two statements.
 */
export function redactScorerOwnedKeys<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((entry) => redactScorerOwnedKeys(entry)) as unknown as T;
  }
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (DENIED.has(key)) continue;
      out[key] = redactScorerOwnedKeys(entry);
    }
    return out as unknown as T;
  }
  return value;
}

/** The runner task as the client may see it. */
export function redactRunnerTaskContent<T extends { content?: unknown }>(task: T): T {
  return { ...task, content: redactScorerOwnedKeys(task.content ?? {}) };
}

/**
 * Every denied key found in a value, with the path to it. Used by the contract
 * tests to fail with something a reader can act on rather than a bare boolean.
 */
export function findScorerOwnedKeys(value: unknown, path = "$"): string[] {
  const found: string[] = [];
  if (Array.isArray(value)) {
    value.forEach((entry, index) => found.push(...findScorerOwnedKeys(entry, `${path}[${index}]`)));
    return found;
  }
  if (value && typeof value === "object") {
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (DENIED.has(key)) found.push(`${path}.${key}`);
      found.push(...findScorerOwnedKeys(entry, `${path}.${key}`));
    }
  }
  return found;
}
