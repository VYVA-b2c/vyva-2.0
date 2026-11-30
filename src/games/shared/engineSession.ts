import { apiFetch } from "@/lib/queryClient";

/**
 * Client side of the Brain Coach engine, phase 2b.
 *
 * The engine path is opt-in and sits beside the legacy path, which is
 * untouched until 1c. A component asks `isEnginePath()` once and, when true,
 * takes its content from the engine step instead of its own
 * `gameData.table(...)` query, and submits a TRACE instead of a verdict.
 *
 * The trace is the whole point. The legacy `response_fields` contracts had
 * each client post its own `accuracy_pct` and correct counts, which made a
 * member's level a number the client chose. The engine scores server-side from
 * the content item it served and ignores anything accuracy-shaped in the body,
 * so a client that sends its own score simply gets it thrown away.
 */

export type EngineStep = {
  step_index: number;
  activity_key: string;
  area: string;
  level: number;
  params: Record<string, unknown>;
  completed: boolean;
  content: {
    id: string;
    content_version: string;
    language: string | null;
    payload: Record<string, unknown>;
  } | null;
};

export type EngineSession = {
  id: string;
  program_key: string;
  mode: "screen" | "voice";
  language: string;
  completed_at: string | null;
  abandoned: boolean;
};

export type EngineStart = { session: EngineSession; step: EngineStep | null };
export type EngineRecord = {
  session: EngineSession;
  recorded_step: { step_index: number; activity_key: string; accuracy_pct: number | null; completed: boolean };
  next_step: EngineStep | null;
};

const BASE = "/api/brain-coach";

/**
 * Opt in with `?engine=1`. A query flag rather than a build flag so the path
 * can be exercised against Development per visit without taking the legacy
 * path away from anyone. Removed in 1c, when the legacy path goes.
 */
export function isEnginePath(search: string = typeof window === "undefined" ? "" : window.location.search): boolean {
  try {
    return new URLSearchParams(search).get("engine") === "1";
  } catch {
    return false;
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await apiFetch(`${BASE}${path}`, init);
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const message = body && typeof body === "object" && typeof (body as { error?: unknown }).error === "string"
      ? (body as { error: string }).error
      : `Brain Coach request failed (${response.status})`;
    throw new Error(message);
  }
  return body as T;
}

/**
 * `clientResultId` must be stable for a given attempt: it is what makes a
 * retry after a dropped connection resume the same session rather than start
 * a second one. Generate it once when the member opens the activity, not per
 * request.
 */
export function newClientResultId(programKey: string): string {
  const random = typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return `${programKey}-${random}`;
}

export function startEngineSession(input: {
  programKey: string; mode?: "screen" | "voice"; clientResultId: string;
}): Promise<EngineStart> {
  return call<EngineStart>("/sessions", {
    method: "POST",
    body: JSON.stringify({
      program_key: input.programKey,
      mode: input.mode ?? "screen",
      client_result_id: input.clientResultId,
    }),
  });
}

export function recordEngineStep(sessionId: string, stepIndex: number, rawResponse: unknown): Promise<EngineRecord> {
  return call<EngineRecord>(`/sessions/${sessionId}/steps/${stepIndex}`, {
    method: "POST",
    body: JSON.stringify({ raw_response: rawResponse }),
  });
}

export function completeEngineSession(sessionId: string): Promise<{ session: EngineSession }> {
  return call(`/sessions/${sessionId}/complete`, { method: "POST" });
}

export function abandonEngineSession(sessionId: string): Promise<{ session: EngineSession }> {
  return call(`/sessions/${sessionId}/abandon`, { method: "POST" });
}

/**
 * Trace builders — one per activity, mirroring the server's scorers.
 *
 * Each takes what the component already tracks while the member plays and
 * shapes it into the contract the matching scorer reads. They deliberately
 * carry no accuracy, no counts and no score: the server derives all of that
 * from the served content item, and sending it would only be ignored.
 */
export const trace = {
  /**
   * Node INDICES tapped, in order — positions in the served `nodes` array,
   * not the text on the node. The visible label is derived from the level's
   * trail_type: an `alternating` trail shows 1, A, 2, B while the payload
   * stores 1, 2, 3, 4. Sending the label would score every alternating trail
   * as one correct tap. A misstep ends the run server-side.
   */
  numberTrails(tapIndices: number[], completionTimeMs?: number) {
    return {
      taps: tapIndices,
      ...(typeof completionTimeMs === "number" ? { completion_time_ms: completionTimeMs } : {}),
    };
  },

  /** One entry per prompt shown. The server resolves the name to its persona. */
  faceNameMatch(picks: Array<{ promptName: string; chosenPersonaId: string }>) {
    return { picks: picks.map((pick) => ({ prompt_name: pick.promptName, chosen_persona_id: pick.chosenPersonaId })) };
  },

  /**
   * Filler indices tapped for the ongoing task, plus when each intention
   * fired. Time intentions report seconds, event intentions report the filler
   * index they fired on — half the served content is each.
   */
  rememberLater(input: {
    ongoingTaps: number[];
    fires: Array<{ intentionIndex: number; atSeconds?: number; atFillerIndex?: number }>;
  }) {
    return {
      ongoing_taps: input.ongoingTaps,
      intention_fires: input.fires.map((fire) => ({
        intention_index: fire.intentionIndex,
        ...(typeof fire.atSeconds === "number" ? { at_seconds: fire.atSeconds } : {}),
        ...(typeof fire.atFillerIndex === "number" ? { at_filler_index: fire.atFillerIndex } : {}),
      })),
    };
  },

  /** Serial-sevens answers in order, and the indices tapped as repeats. */
  dualTaskWalk(serialAnswers: number[], matchTaps: number[]) {
    return { serial_answers: serialAnswers, match_taps: matchTaps };
  },

  /** count_compare reports a count per sound; single mode reports tap times. */
  listenClosely(input: { counts?: Record<string, number>; tapsMs?: number[] }) {
    return {
      ...(input.counts ? { counts: input.counts } : {}),
      ...(input.tapsMs ? { taps_ms: input.tapsMs } : {}),
    };
  },
};
