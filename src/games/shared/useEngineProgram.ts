import { useCallback, useEffect, useRef, useState } from "react";
import {
  abandonEngineSession,
  completeEngineSession,
  newClientResultId,
  recordEngineStep,
  startEngineSession,
  type EngineStep,
} from "./engineSession";

/**
 * Owns one engine session for one program.
 *
 * This is the piece that cannot live in a game component. A program is a
 * sequence of slots — Memory and Focus is `area:memory`, `area:focus`,
 * `face_name_match` — and the server decides which activity fills each one, so
 * the first step of a session is whatever the slot filler picked and not
 * whichever activity the member tapped to get here. `SessionRunner` also
 * refuses to complete a session until every slot is recorded, and the leveller
 * only runs on completion. A single-activity component that starts its own
 * session therefore gets handed content it cannot render and can never finish
 * what it started.
 *
 * So the session belongs to the runner: it starts it, hands each step to
 * whichever component can render that activity, records the trace that comes
 * back, and completes once the server stops offering steps.
 */

export type EngineProgramStatus = "starting" | "playing" | "completed" | "error";

export type EngineProgram = {
  status: EngineProgramStatus;
  step: EngineStep | null;
  /** Index of the step being played, 1-based, and how many the program has. */
  position: { current: number; total: number | null };
  error: Error | null;
  /** Hand back what the member did. Advances to the next step, or completes. */
  submit: (rawResponse: unknown) => Promise<void>;
  /** Leaves the session abandoned, which still banks the completed steps. */
  leave: () => Promise<void>;
};

export function useEngineProgram(programKey: string, enabled = true): EngineProgram {
  const [status, setStatus] = useState<EngineProgramStatus>("starting");
  const [step, setStep] = useState<EngineStep | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [total, setTotal] = useState<number | null>(null);

  // The idempotency key is generated and stored BEFORE the start request goes
  // out. If the response is lost after the server has created the session, a
  // retry has to carry the same key or it opens a second session instead of
  // resuming the first.
  const session = useRef<{ id: string | null; clientResultId: string | null }>({ id: null, clientResultId: null });
  const started = useRef(false);

  useEffect(() => {
    if (!enabled || started.current) return;
    started.current = true;
    let cancelled = false;

    (async () => {
      try {
        session.current.clientResultId ??= newClientResultId(programKey);
        const result = await startEngineSession({
          programKey,
          clientResultId: session.current.clientResultId,
        });
        if (cancelled) return;
        session.current.id = result.session.id;
        setStep(result.step);
        setStatus(result.step ? "playing" : "completed");
      } catch (cause) {
        if (cancelled) return;
        // Let the next mount retry with the same key rather than stranding it.
        started.current = false;
        setError(cause instanceof Error ? cause : new Error(String(cause)));
        setStatus("error");
      }
    })();

    return () => { cancelled = true; };
  }, [enabled, programKey]);

  const submit = useCallback(async (rawResponse: unknown) => {
    const sessionId = session.current.id;
    if (!sessionId || !step) return;
    try {
      const recorded = await recordEngineStep(sessionId, step.step_index, rawResponse);
      if (recorded.next_step) {
        setStep(recorded.next_step);
        return;
      }
      // No step left to offer, so every slot is recorded and completion is
      // what runs the leveller.
      setTotal(step.step_index + 1);
      await completeEngineSession(sessionId);
      setStep(null);
      setStatus("completed");
    } catch (cause) {
      setError(cause instanceof Error ? cause : new Error(String(cause)));
      setStatus("error");
    }
  }, [step]);

  const leave = useCallback(async () => {
    const sessionId = session.current.id;
    if (!sessionId || status === "completed") return;
    try {
      await abandonEngineSession(sessionId);
    } catch (cause) {
      // Leaving must not trap the member on the activity.
      console.warn("Could not mark the Brain Coach session abandoned.", cause);
    }
  }, [status]);

  return {
    status,
    step,
    position: { current: (step?.step_index ?? 0) + 1, total },
    error,
    submit,
    leave,
  };
}
