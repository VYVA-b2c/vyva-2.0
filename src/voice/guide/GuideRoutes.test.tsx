import { useContext } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { GuideRoutes } from "./GuideRoutes";
import { Controls } from "./controls";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "fixture" } }) }));
vi.mock("@/i18n", () => ({ useLanguage: () => ({ language: "en", profileId: "fixture" }) }));
vi.mock("@/hooks/useBrainCoachNavigate", () => ({ useBrainCoachNavigate: () => vi.fn() }));
vi.mock("@/hooks/useVyvaVoice", () => ({ useVyvaVoice: () => ({ status: "idle" }) }));
vi.mock("@/games/brainCoachCatalog", () => ({ BRAIN_COACH_MODULES: [] }));
vi.mock("@/components/brain/BrainCoachFlowShell", () => ({}));
vi.mock("@/games/shared/CoachIntro", () => ({}));
vi.mock("./authenticatedGuide", () => ({}));
vi.mock("./catalogue", () => ({ catalogue: async () => [], copy: () => ["Guide"], screen: () => "menu" }));

function Start() {
  const controls = useContext(Controls);
  return <button onClick={controls?.click}>Start fixture</button>;
}

it("keeps the guide on rerender and closes it once on pagehide", async () => {
  const close = vi.fn();
  const connect = vi.fn(async () => ({ close, mute: vi.fn(), update: vi.fn() }));
  const view = () => (
    <MemoryRouter initialEntries={["/mind-memory"]}>
      <Routes>
        <Route element={<GuideRoutes connect={connect} />}>
          <Route path="/mind-memory" element={<Start />} />
        </Route>
      </Routes>
    </MemoryRouter>
  );
  const { rerender, unmount } = render(view());
  await act(async () => { fireEvent.click(screen.getByText("Start fixture")); });
  expect(screen.getByRole("status").textContent).toBe("Guide");
  rerender(view());
  expect(connect).toHaveBeenCalledTimes(1);
  expect(close).not.toHaveBeenCalled();
  act(() => { window.dispatchEvent(new Event("pagehide")); });
  unmount();
  expect(close).toHaveBeenCalledTimes(1);
});

it("keeps the original connection timeout across rerenders", async () => {
  vi.useFakeTimers();
  const connect = vi.fn(() => new Promise<never>(() => {}));
  const view = () => (
    <MemoryRouter initialEntries={["/mind-memory"]}>
      <Routes>
        <Route element={<GuideRoutes connect={connect} />}>
          <Route path="/mind-memory" element={<Start />} />
        </Route>
      </Routes>
    </MemoryRouter>
  );
  const { rerender, unmount } = render(view());
  try {
    await act(async () => { fireEvent.click(screen.getByText("Start fixture")); });
    act(() => { vi.advanceTimersByTime(15000); });
    rerender(view());
    expect(screen.queryByRole("alert")).toBeNull();
    act(() => { vi.advanceTimersByTime(5000); });
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(connect).toHaveBeenCalledTimes(1);
  } finally {
    unmount();
    vi.useRealTimers();
  }
});
