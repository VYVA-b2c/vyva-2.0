import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAbandonCognitiveAssessment } from "./useAbandonCognitiveAssessment";
import { apiFetch } from "@/lib/queryClient";

vi.mock("@/lib/queryClient", () => ({ apiFetch: vi.fn() }));

type Call = { url: string; taskDefinitionId: string | null; keepalive: boolean };

function calls(): Call[] {
  return vi.mocked(apiFetch).mock.calls.map(([url, options]) => ({
    url: String(url),
    taskDefinitionId: JSON.parse(String(options?.body)).taskDefinitionId,
    keepalive: Boolean(options?.keepalive),
  }));
}

beforeEach(() => {
  vi.mocked(apiFetch).mockReset();
  vi.mocked(apiFetch).mockResolvedValue({ ok: true, json: async () => ({}) } as Response);
});

function Surface(props: { sessionId: string | null; currentTaskId: string | null; isComplete?: boolean }) {
  const abandon = useAbandonCognitiveAssessment({
    sessionId: props.sessionId,
    currentTaskId: props.currentTaskId,
    isComplete: props.isComplete ?? false,
  });
  return <button onClick={() => abandon.markComplete()}>finish</button>;
}

describe("useAbandonCognitiveAssessment", () => {
  it("reports the task the member was on when the runner unmounts", () => {
    const view = render(<Surface sessionId="s-1" currentTaskId="digit_span" />);
    expect(calls()).toHaveLength(0);

    view.unmount();

    expect(calls()).toEqual([{
      url: "/api/cognitive-assessment/sessions/s-1/abandon",
      taskDefinitionId: "digit_span",
      keepalive: false,
    }]);
  });

  it("reports the task shown at the moment of leaving, not the first one", () => {
    // The guard that matters: an effect that depended on the current task
    // would tear down and re-arm on every step, reporting an abandonment for a
    // member who is still working. Stepping through tasks must stay silent.
    const view = render(<Surface sessionId="s-1" currentTaskId="orientation" />);
    view.rerender(<Surface sessionId="s-1" currentTaskId="fluency_semantic" />);
    view.rerender(<Surface sessionId="s-1" currentTaskId="clock_drawing" />);
    expect(calls()).toHaveLength(0);

    view.unmount();

    expect(calls().map((call) => call.taskDefinitionId)).toEqual(["clock_drawing"]);
  });

  it("sends once when the page hides and then unmounts", () => {
    const view = render(<Surface sessionId="s-1" currentTaskId="digit_span" />);

    window.dispatchEvent(new Event("pagehide"));
    view.unmount();

    expect(calls()).toHaveLength(1);
    // keepalive on the page-hide path: a plain fetch is cancelled on unload.
    expect(calls()[0].keepalive).toBe(true);
  });

  it("stays silent once the check-in is finished", () => {
    const view = render(<Surface sessionId="s-1" currentTaskId="subjective_concern" />);
    view.getByRole("button", { name: "finish" }).click();

    window.dispatchEvent(new Event("pagehide"));
    view.unmount();

    expect(calls()).toHaveLength(0);
  });

  it("stays silent when the session was already complete on load", () => {
    const view = render(<Surface sessionId="s-1" currentTaskId="digit_span" isComplete />);
    view.unmount();
    expect(calls()).toHaveLength(0);
  });

  it("stays silent when there is no session yet", () => {
    const view = render(<Surface sessionId={null} currentTaskId={null} />);
    view.unmount();
    expect(calls()).toHaveLength(0);
  });

  it("reports an abandonment with no task when none has been shown", () => {
    const view = render(<Surface sessionId="s-1" currentTaskId={null} />);
    view.unmount();
    expect(calls()).toEqual([{
      url: "/api/cognitive-assessment/sessions/s-1/abandon",
      taskDefinitionId: null,
      keepalive: false,
    }]);
  });

  it("does not surface a failed report as an unhandled rejection", async () => {
    vi.mocked(apiFetch).mockRejectedValue(new Error("offline"));
    const view = render(<Surface sessionId="s-1" currentTaskId="digit_span" />);
    view.unmount();
    await Promise.resolve();
    expect(calls()).toHaveLength(1);
  });
});
