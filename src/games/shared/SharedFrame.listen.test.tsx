import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("@/i18n", () => ({
  useLanguage: () => ({ language: "en", t: (key:string, fallback?:string) => fallback ?? key }),
}));
const audio = vi.hoisted(() => ({ create: vi.fn(), schedule: vi.fn() }));
vi.mock("./listenCloselyAudio", () => ({
  canUseListenCloselyAudio: () => true,
  createListenCloselyAudioContext: audio.create,
  scheduleListenCloselySoundscape: audio.schedule,
  playListenCloselySound: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it.each(["missing", "reject", "empty", "throw", "interrupted", "stalled"])(
  "withholds a scheduled trace on %s and accepts one successful retry", async (failure) => {
    const origin = "https://console.example.test";
    vi.stubEnv("VITE_BRAIN_COACH_CONSOLE_ORIGIN", origin);
    const parentWindow = document.createElement("iframe");
    document.body.appendChild(parentWindow);
    const host = parentWindow.contentWindow!;
    const post = vi.spyOn(host, "postMessage").mockImplementation(() => {});
    vi.stubGlobal("parent", host);
    const { default: SharedFrame } = await import("./SharedFrame");
    render(<SharedFrame />);
    const step = {
      step_index: 1, activity_key: "listen_closely", area: "focus", level: 3,
      params: { duration_seconds: 8, response_window_ms: 1500 }, completed: false,
      content: { id: "synthetic", content_version: "v1", language: null,
        payload: { mode: "find_it", target_sound_character: "ring", target_event_times: [1000] } },
      assets: [],
    };
    act(() => {
      window.dispatchEvent(new MessageEvent("message", {
        source: host, origin, data: { type: "coach.step", step },
      }));
    });
    const button = await screen.findByTestId("button-listen-closely-start", {}, { timeout: 10000 });
    vi.useFakeTimers();
    const context = {
      state: failure === "reject" ? "suspended" : "running", currentTime: 0,
      resume: async () => { throw Error("blocked"); }, close: async () => {},
      onstatechange: null as null | (() => void),
    };
    audio.create.mockReturnValue(failure === "missing" ? null : context);
    audio.schedule.mockImplementation(() => {
      if (failure === "throw") throw Error("schedule");
      return failure !== "empty";
    });
    await act(async () => { fireEvent.click(button); });
    if (failure === "interrupted") {
      context.state = "interrupted";
      act(() => { context.onstatechange?.(); });
    }
    await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
    const trace = expect.objectContaining({ type: "coach.trace" });
    expect(post).not.toHaveBeenCalledWith(trace, origin);
    const retry = { ...context, state: "running" };
    audio.create.mockReturnValue(retry);
    audio.schedule.mockReturnValue(true);
    await act(async () => { fireEvent.click(screen.getByTestId("button-listen-closely-start")); });
    retry.currentTime = 10;
    await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
    expect(post).toHaveBeenCalledWith(trace, origin);
    expect(post.mock.calls.filter(([msg]) => (msg as {type?:string})?.type === "coach.trace")).toHaveLength(1);
    parentWindow.remove();
  }, 20000,
);
