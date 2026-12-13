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

describe("Listen Closely", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
    window.localStorage.clear();
    i18n.language = "en";
    i18n.t = (_key: string, fallback?: string) => fallback ?? _key;
  });

  it("shows the tutorial once and reopens it from Instructions", async () => {
    render(<ListenClosely userId="" onExit={vi.fn()} />);

    expect(await screen.findByText("Hear the sound. Then respond.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    expect(window.localStorage.getItem("listenClosely:tutorialSeen:v1")).toBe("true");
    expect(await screen.findByRole("button", { name: "Start" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Instructions" }));

    expect(await screen.findByText("Hear the sound. Then respond.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    expect(await screen.findByRole("button", { name: "Start" })).toBeInTheDocument();
  });

  it("renders the senior-friendly intro and starts the listening screen", async () => {
    window.localStorage.setItem("listenClosely:tutorialSeen:v1", "true");
    const onExit = vi.fn();
    render(<ListenClosely userId="" onExit={onExit} />);

    expect(await screen.findByRole("heading", { name: /Hear your target sound|Which sound happened more\?/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Listen Closely", level: 1 })).toBeInTheDocument();
    if (screen.queryByText("Which sound happened more?")) {
      // The compare instruction (translated copy or its fallback) and the extra counting step.
      expect(screen.getByText(/choose (which one you heard more often|the one you hear most)/)).toBeInTheDocument();
      expect(screen.getByText("2. Count")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Hear sounds" })).not.toBeInTheDocument();
      // One preview button per sound; which two sounds is random.
      const soundButtons = screen.getAllByRole("button").filter((button) => button.textContent && !/^(Instructions|Start)$/.test(button.textContent));
      expect(soundButtons).toHaveLength(2);
    }
    expect(screen.getByRole("button", { name: "Start" })).toHaveClass("min-h-[60px]");
    expect(screen.getByText("1. Listen")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Start" }));

    expect(
      await screen.findAllByText(/Tap when you hear it\.|Just listen\.|Listen to both sounds/),
    ).not.toHaveLength(0);
  });

  it("exits through the provided callback from the intro", async () => {
    window.localStorage.setItem("listenClosely:tutorialSeen:v1", "true");
    const onExit = vi.fn();
    render(<ListenClosely userId="" onExit={onExit} />);

    fireEvent.click(await screen.findByRole("button", { name: "Back" }));

    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it("keeps an engine-controlled round running when the language changes", async () => {
    vi.useFakeTimers();
    window.localStorage.setItem("listenClosely:tutorialSeen:v1:member-1", "true");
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
      await vi.advanceTimersByTimeAsync(8_500);
    });
    expect(onEngineTrace).toHaveBeenCalledTimes(1);
  });
});
