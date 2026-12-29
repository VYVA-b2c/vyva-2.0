import type { JsonObject } from "./core/types.js";
export function redactPayload(activityKey: string, payload: JsonObject | null | undefined): JsonObject | null {
  if (!payload) return null;
  if (activityKey === "dual_task_walk") {
    return { start_number: payload.start_number, symbol_stream: payload.symbol_stream,
      answer_count: Array.isArray(payload.expected_answers) ? payload.expected_answers.length : 0 };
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

