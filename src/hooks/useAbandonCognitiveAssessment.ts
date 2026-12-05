import { useCallback, useEffect, useRef } from "react";
import { apiFetch } from "@/lib/queryClient";
import type {
  CognitiveAssessmentAbandonSessionRequest,
} from "../../shared/cognitiveAssessmentRunner";

/**
 * Reports that a member left a check-in before finishing, and which task they
 * were on.
 *
 * There is no "leave" button in the runner. A member who stops does it by
 * navigating elsewhere in the app, going back, or closing the tab, so the two
 * signals that exist are the component unmounting and the page hiding. This
 * hook covers both and nothing else, because anything else would be guesswork
 * about intent.
 *
 * Why the task id lives in a ref rather than coming in as an argument: the
 * unmount cleanup closes over whatever it captured when the effect ran. An
 * effect that depends on the current task would tear down and re-arm on every
 * step, firing the cleanup mid-session and reporting an abandonment for a
 * member who is still working. So the effect is armed once and reads the
 * latest task through a ref.
 *
 * `keepalive` rather than `navigator.sendBeacon`: this app authenticates with
 * a bearer token, and `sendBeacon` cannot set headers, so a beacon would
 * arrive unauthenticated and be rejected. `fetch` with `keepalive: true` keeps
 * the request alive past unload and does send headers.
 */
export function useAbandonCognitiveAssessment(input: {
  sessionId: string | null;
  /** The task the member is on right now, or null before one is shown. */
  currentTaskId: string | null;
  /**
   * True once the check-in is finished. Set this before the member is sent to
   * the report: the component unmounts on that navigation, and without it the
   * unmount would report a completed check-in as abandoned.
   */
  isComplete: boolean;
}) {
  const state = useRef(input);
  state.current = input;

  // Set imperatively, not derived from a render. Completing the last task
  // navigates to the report inside the mutation's success handler, which
  // unmounts this component — React may not have re-rendered with the new
  // `isComplete` by then, so the ref above could still say false and the
  // unmount would report a finished check-in as abandoned. The caller sets
  // this before navigating, so the flag is true no matter how the renders
  // land. The server's `completed_at is null` guard is the backstop.
  const completed = useRef(false);
  const markComplete = useCallback(() => {
    completed.current = true;
  }, []);

  // One session is abandoned once. Both exit signals can fire for a single
  // departure — a navigation unmounts the component and may hide the page —
  // and the server is idempotent, but there is no reason to send the second
  // request. Keyed by session id so a new check-in in the same mount re-arms.
  const reported = useRef<string | null>(null);

  const report = useCallback((options?: { keepalive?: boolean }) => {
    const { sessionId, currentTaskId, isComplete } = state.current;
    if (!sessionId || isComplete || completed.current) return;
    if (reported.current === sessionId) return;
    reported.current = sessionId;

    const body: CognitiveAssessmentAbandonSessionRequest = { taskDefinitionId: currentTaskId };
    // Deliberately not awaited and deliberately swallowed. This runs while the
    // page is going away, so there is nobody to show an error to and nothing
    // useful to retry into; a rejected promise here would only surface as an
    // unhandled rejection in the console.
    void apiFetch(`/api/cognitive-assessment/sessions/${sessionId}/abandon`, {
      method: "POST",
      body: JSON.stringify(body),
      keepalive: options?.keepalive ?? false,
    }).catch(() => undefined);
  }, []);

  useEffect(() => {
    // `pagehide` rather than `beforeunload`: it fires for tab close, reload and
    // cross-document navigation, and unlike `beforeunload` it also fires when
    // a mobile browser backgrounds the page, which is where a senior-facing
    // app loses sessions most often. `unload` is unreliable on mobile Safari
    // and blocks the back/forward cache.
    const onPageHide = () => report({ keepalive: true });
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      report();
    };
  }, [report]);

  return { report, markComplete };
}
