import { asArray, asFiniteNumber, asObject, pct, unscoreable } from "./types.js";
import type { ActivityScorer, ScoreInput } from "./types.js";

/**
 * Auditory attention. Two modes exist in the content, and the payload carries
 * the answer key for both:
 *
 *   mode: "count_compare"  — how many of each sound
 *   mode: "single"         — tap on each target as it happens
 *
 *   target_sound_character:        "drip"
 *   target_event_times:            [2542, 9043, 16064]        ms
 *   second_target_sound_character: "chime"
 *   second_target_event_times:     [3103, 8054, 13005, 17956]
 *
 * Response contracts:
 *   count_compare: { counts: { drip: 3, chime: 4 } }
 *   single:        { taps_ms: [2600, 9100, 16200] }
 *
 * `single` needs the level's `response_window_ms` to decide whether a tap lands
 * on a target, which is why scorers receive the level params.
 */
function targetGroups(input: ScoreInput): Array<{ character: string | null; times: number[] }> {
  const groups: Array<{ character: string | null; times: number[] }> = [];
  for (const [charKey, timesKey] of [
    ["target_sound_character", "target_event_times"],
    ["second_target_sound_character", "second_target_event_times"],
  ] as const) {
    const times = (asArray(input.payload[timesKey]) ?? [])
      .map((value) => asFiniteNumber(value))
      .filter((value): value is number => value !== null);
    if (!times.length) continue;
    const character = input.payload[charKey];
    groups.push({ character: typeof character === "string" ? character : null, times });
  }
  return groups;
}

export const scoreListenClosely: ActivityScorer = (input, raw) => {
  const groups = targetGroups(input);
  if (!groups.length) return unscoreable("served payload has no target event times");

  const response = asObject(raw);
  if (!response) return unscoreable("response is not an object");

  const mode = typeof input.payload.mode === "string" ? input.payload.mode : "single";

  if (mode === "count_compare") {
    const counts = asObject(response.counts);
    if (!counts) return unscoreable("count_compare response has no counts object");
    let correct = 0;
    for (const group of groups) {
      if (!group.character) continue;
      const reported = asFiniteNumber(counts[group.character]);
      if (reported !== null && reported === group.times.length) correct += 1;
    }
    const scoreable = groups.filter((group) => group.character).length;
    if (!scoreable) return unscoreable("served payload names no sound characters to count");
    return { accuracyPct: pct(correct, scoreable), score: null };
  }

  // --- single: a tap within the level's window of an unclaimed target is a hit
  const window = asFiniteNumber(input.params.response_window_ms);
  if (window === null || window <= 0) return unscoreable("level has no response_window_ms to judge a tap against");
  const taps = (asArray(response.taps_ms) ?? [])
    .map((value) => asFiniteNumber(value))
    .filter((value): value is number => value !== null)
    .sort((a, b) => a - b);

  const allTargets = groups.flatMap((group) => group.times).sort((a, b) => a - b);
  const claimed = new Set<number>();
  let hits = 0;
  let falseAlarms = 0;
  for (const tap of taps) {
    let matched = -1;
    for (let index = 0; index < allTargets.length; index += 1) {
      if (claimed.has(index)) continue;
      if (Math.abs(tap - allTargets[index]!) <= window) { matched = index; break; }
    }
    if (matched >= 0) { claimed.add(matched); hits += 1; } else falseAlarms += 1;
  }

  const accuracyPct = pct(hits, allTargets.length);
  const score = pct(Math.max(0, hits - falseAlarms), allTargets.length);
  return { accuracyPct, score };
};
