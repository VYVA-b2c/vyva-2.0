import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import ListenClosely from "./ListenClosely";

const i18n = vi.hoisted(() => ({
  language: "en",
  t: (_key: string, fallback?: string) => fallback ?? _key,
}));

vi.mock("@/i18n", () => ({
  useLanguage: () => i18n,
}));

vi.mock("./shared/brainCoachSessions", () => ({
  recordCognitiveSession: vi.fn(async () => ({ persisted: false })),
}));

function stubRunningAudio() {
  vi.stubGlobal("AudioContext", class {
    state = "running";
    get currentTime() { return performance.now() / 1000; }
    destination = {};
    createOscillator() {
      return { frequency: { setValueAtTime: vi.fn() }, connect: vi.fn(), start: vi.fn(), stop: vi.fn() };
    }
    createGain() {
      return { gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() }, connect: vi.fn() };
    }
    async close() {}
  });
}

describe("Listen Closely", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.clearAllMocks();
    window.localStorage.clear();
    i18n.language = "en";
    i18n.t = (_key: string, fallback?: string) => fallback ?? _key;
  });

  it("offers a sound preview and Start on the first screen", async () => {
    stubRunningAudio();
    render(<ListenClosely userId="" onExit={vi.fn()} />);
    expect(await screen.findByRole("heading", { name: "How to play" })).toBeVisible();
    expect(screen.getByText("Tap to hear a sample.")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Continue" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start" })).toHaveClass("min-h-[60px]");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start" }));
    });
    expect(screen.queryByRole("button", { name: "Start" })).not.toBeInTheDocument();

    expect(
      await screen.findAllByText(/Tap when you hear it\.|Choose the sound|Listen to both sounds|Sound stopped or could not start\./),
    ).not.toHaveLength(0);
  });

  it("exits through the provided callback from the intro", async () => {
    const onExit = vi.fn();
    render(<ListenClosely userId="" onExit={onExit} />);

    fireEvent.click(await screen.findByRole("button", { name: "Back" }));

    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it("keeps an engine-controlled round running when the language changes", async () => {
    vi.useFakeTimers();
    stubRunningAudio();
    const onEngineTrace = vi.fn();
    const engineStep = {
      step_index: 2,
      activity_key: "listen_closely",
      area: "focus",
      level: 1,
      completed: false,
      params: { duration_seconds: 8, response_window_ms: 1600 },
      content: {
        id: "44444444-4444-4444-8444-444444444444",
        content_version: "test-v1",
        language: null,
        payload: { target_sound_character: "drip", target_event_times: [1000] },
      },
      assets: [],
    };
    const view = render(
      <ListenClosely
        userId="member-1"
        onExit={vi.fn()}
        engineStep={engineStep}
        onEngineTrace={onEngineTrace}
      />,
    );

    await act(async () => {
      fireEvent.click(screen.getByTestId("button-listen-closely-start"));
    });
    expect(screen.getByText("Tap when you hear it.")).toBeInTheDocument();

    i18n.language = "es";
    i18n.t = (_key: string, fallback?: string) => fallback ? `[es] ${fallback}` : _key;
    view.rerender(
      <ListenClosely
        userId="member-1"
        onExit={vi.fn()}
        engineStep={engineStep}
        onEngineTrace={onEngineTrace}
      />,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(9_000);
    });
    expect(onEngineTrace).toHaveBeenCalledTimes(1);
  });
});
