import { apiFetch } from "@/lib/queryClient";

/**
 * Client side of the Brain Coach engine, phase 2b.
 *
 * The engine path is opt-in and sits beside the legacy path, which is
 * untouched until 1c. Opting in means going to the runner route, which owns
 * the session: a program is a sequence of slots the server fills, so no single
 * activity can start or finish one. A component on this path takes its content
 * from the engine step it is handed instead of its own `gameData.table(...)`
 * query, and hands back a TRACE instead of a verdict.
 *
 * The trace is the whole point. The legacy `response_fields` contracts had
 * each client post its own `accuracy_pct` and correct counts, which made a
 * member's level a number the client chose. The engine scores server-side from
 * the content item it served and ignores anything accuracy-shaped in the body,
 * so a client that sends its own score simply gets it thrown away.
 */

export type EngineAsset = {
  id: string;
  kind: string;
  attributes: Record<string, unknown>;
  labels: Record<string, unknown>;
};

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
  /**
   * The assets the payload references, resolved by the server. A payload names
   * them by id only — `face_name_match` is a bare list of `persona_ids` — so
   * these are what an asset-backed activity actually renders. Looking them up
   * in the legacy per-game tables instead would mean rendering content the
   * engine did not serve.
   */
  assets: EngineAsset[];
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
   * Node INDICES tapped, in order, EVERY tap including the ones the board
   * turned down — positions in the served `nodes` array, not the text on the
   * node. Indices so that the scorer never has to agree with a client about
   * how a node is rendered, and every tap because the server derives both how
   * far the member got and how many slips it cost from this one array. Sending
   * only the accepted taps reports a flawless run by omission.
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

  /** Every card reveal, in order. Pair identity and efficiency are derived server-side. */
  memoryMatch(reveals: string[], elapsedMs?: number) {
    return { reveals: [...reveals], ...(elapsedMs === undefined ? {} : { elapsed_ms: elapsedMs }) };
  },

  /** The choices the member made, in selection order. */
  wordRecall(selectedWords: string[]) {
    return { selected_words: [...selectedWords] };
  },

  /** Every tile tapped, in order. The expected order stays in the served payload. */
  sequenceMemory(taps: string[]) {
    return { taps: [...taps] };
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
  dualTaskWalk(serialAnswers: (number | null)[], matchTaps: number[]) {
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
