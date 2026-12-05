import type { JsonObject } from "./types.js";

/**
 * Remove server-only scoring data before a content payload reaches a member
 * client. Riddles use an allowlist because payloads contain the answer key;
 * the only fields needed to present one item are its riddle, hint and topic.
 */
export function redactBrainCoachPayload(
  activityKey: string,
  payload: JsonObject | null | undefined,
): JsonObject | null {
  if (!payload) return null;

  if (activityKey === "riddles") {
    const visible: JsonObject = {};
    for (const key of ["riddle", "hint", "topic"]) {
      if (Object.prototype.hasOwnProperty.call(payload, key)) visible[key] = payload[key];
    }
    return visible;
  }

  if (activityKey !== "remember_later") return payload;
  const filler = payload.filler_stream;
  if (!Array.isArray(filler)) return payload;
  return {
    ...payload,
    filler_stream: filler.map((entry) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) return entry;
      const { matches_rule: _omitted, ...rest } = entry as Record<string, unknown>;
      return rest;
    }),
  };
}
