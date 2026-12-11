/**
 * Pure half of `verify-voice-session.mjs`: decides whether a voice session's
 * stored JSONB holds anything it should not.
 *
 * Pure and tested here so the rule can be broken on purpose; the script is the
 * database half. Same split as `bcContentDrift.mjs`.
 *
 * WHY A WHITELIST
 *
 * `voiceSessions.ts` persists only server-derived outcomes:
 * `bc_session_steps.raw_response` is `{voice_details: [{detail_key, status,
 * points, max_points}, ...]}` and nothing else. The comment at the point of use
 * says it must not carry "the answers or a reversible low-entropy answer
 * fingerprint".
 *
 * A blacklist of words like `transcript` would pass a field named `heard`,
 * `utterance` or `said`, and the whole risk is a field nobody thought to name.
 * So anything outside the expected set fails, and the check reports the path
 * rather than a yes/no.
 */

/** Keys allowed at the top level of a step's raw_response. */
export const ALLOWED_RAW_KEYS = Object.freeze(new Set(["voice_details"]));

/** Keys allowed on each entry inside voice_details. */
export const ALLOWED_DETAIL_KEYS = Object.freeze(
  new Set(["detail_key", "status", "points", "max_points"]),
);

/**
 * Returns the dotted paths of every key that is not expected.
 *
 * @param value      the JSONB value, already parsed
 * @param path       path prefix for reporting; "" at the root
 * @param allowedTop key set for this level; null means use ALLOWED_DETAIL_KEYS
 */
export function unexpectedKeys(value, path = "", allowedTop = ALLOWED_RAW_KEYS) {
  const bad = [];
  if (value === null || value === undefined || typeof value !== "object") return bad;

  if (Array.isArray(value)) {
    value.forEach((entry, i) => {
      // Array entries are detail objects, so they take the detail key set.
      bad.push(...unexpectedKeys(entry, `${path}[${i}]`, null));
    });
    return bad;
  }

  for (const [key, child] of Object.entries(value)) {
    const here = path ? `${path}.${key}` : key;
    const allowed = allowedTop ?? ALLOWED_DETAIL_KEYS;
    if (!allowed.has(key)) bad.push(here);
    // Descend even through a permitted key: a permitted container can still
    // hide a leak one level down.
    bad.push(...unexpectedKeys(child, here, key === "voice_details" ? null : allowedTop ?? null));
  }

  return bad;
}

/** True when the value holds nothing unexpected. */
export function isClean(value, allowedTop = ALLOWED_RAW_KEYS) {
  return unexpectedKeys(value, "", allowedTop).length === 0;
}
