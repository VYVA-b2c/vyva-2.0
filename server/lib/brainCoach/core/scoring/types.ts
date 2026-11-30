import type { ContentAsset, JsonObject } from "../types.js";

/**
 * What a scorer is given. `payload` is the content item that was actually
 * served, read back from the database by `content_item_id` — never anything the
 * client sends alongside its answer. `assets` are the content assets that
 * payload references, resolved by the session runner so scorers stay pure.
 */
export interface ScoreInput {
  payload: JsonObject;
  assets: readonly ContentAsset[];
  /**
   * The level's `bc_activity_levels.params`. Some thresholds legitimately live
   * here rather than on the item — `response_window_ms` decides whether a tap
   * counts as a hit in listen_closely — which is the payload/parameter split
   * working as designed, not a leak.
   */
  params: JsonObject;
  language: string;
}

export interface ScoreResult {
  /** 0–100, or null when the response cannot be scored against the served content. */
  accuracyPct: number | null;
  /** Activity-specific composite, where the activity has one. Never feeds the leveller. */
  score: number | null;
  /** Set when accuracyPct is null, so the reason is visible rather than silent. */
  unscoreable?: string;
}

/**
 * Pure: served content and raw response in, numbers out. No database, no clock,
 * no randomness.
 *
 * **The denominator always comes from `payload`, never from `raw`.** A response
 * that reports three correct answers when the payload served five items scores
 * 60%, not 100%. This is the whole reason scoring moved server-side: the
 * legacy `response_fields` contracts had clients send their own
 * `accuracy_pct`, `n2f_correct` and `nodes_total`, which made the member's
 * level a number the client chose.
 */
export type ActivityScorer = (input: ScoreInput, raw: unknown) => ScoreResult;

export function unscoreable(reason: string): ScoreResult {
  return { accuracyPct: null, score: null, unscoreable: reason };
}

export function pct(correct: number, total: number): number {
  if (!(total > 0)) return 0;
  const bounded = Math.max(0, Math.min(correct, total));
  return Math.round((bounded / total) * 10000) / 100;
}

export function asObject(value: unknown): JsonObject | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as JsonObject) : null;
}

export function asArray(value: unknown): unknown[] | null {
  return Array.isArray(value) ? value : null;
}

export function asFiniteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
