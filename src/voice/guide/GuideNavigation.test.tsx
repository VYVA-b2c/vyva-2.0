import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { useContext } from "react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Controls } from "./controls";
import { GuideRoutes, type Connect } from "./GuideRoutes";

const state = vi.hoisted(() => ({
  language: "en",
  status: "idle",
  lookup: Promise.resolve(),
}));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "a" }, isLoading: false }),
}));
vi.mock("@/i18n", () => ({
  useLanguage: () => ({
    language: state.language,
    profileId: "a",
    t: (_key: string, text: string) => text,
  }),
}));
vi.mock("@/hooks/useVyvaVoice", () => ({
  useVyvaVoice: () => ({ isPreparing: false, status: state.status }),
}));
vi.mock("@/hooks/useBrainCoachNavigate", async () => {
  const router = await import("react-router-dom");
  return { useBrainCoachNavigate: () => router.useNavigate() };
});
vi.mock("@/lib/queryClient", () => ({
  apiFetch: async () => {
    await state.lookup;
    return new Response(null, { status: 404 });
  },
}));

type Tool = Parameters<Connect>[0]["tool"];
let tool: Tool;
const channel = { mute: vi.fn(), close: vi.fn(), update: vi.fn() };
const connect: Connect = async (options) => {
  tool = options.tool;
  return channel;
};
function Hub({ id, name }: { id: string; name: string }) {
  const control = useContext(Controls),
    navigate = useNavigate();
  return (
    <main data-testid={id}>
      <h1>{name}</h1>
      <button onClick={control?.click}>guide</button>
      <button onClick={() => navigate("/brain-coach/focus")}>by hand</button>
      <button data-testid="touch-start">play</button>
    </main>
  );
}
async function open() {
  render(
    <MemoryRouter initialEntries={["/mind-memory"]}>
      <Routes>
        <Route element={<GuideRoutes connect={connect} />}>
          <Route
            path="/mind-memory"
            element={<Hub id="mind-memory-master-layout" name="Home" />}
          />
          <Route
            path="/brain-coach/remember"
            element={<Hub id="memory-games-flow-shell" name="Memory" />}
          />
          <Route
            path="/brain-coach/focus"
            element={<Hub id="attention-boosters-flow-shell" name="Focus" />}
          />
          <Route path="/brain-coach/calm" element={<p>Still loading</p>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
  await act(async () => fireEvent.click(screen.getByText("guide")));
}
// Ask for a screen, then let React draw it, as in the browser.
async function show(id: string) {
  let pending!: Promise<object>;
  await act(async () => void (pending = tool("show_brain_screen", { id })));
  return pending;
}
const last = () => channel.update.mock.lastCall?.[0];
beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(state, {
    language: "en",
    status: "idle",
    lookup: Promise.resolve(),
  });
  window.scrollTo = vi.fn() as never;
  // jsdom has no layout: treat every mounted element as visible.
  vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([
    {},
  ] as unknown as DOMRectList);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("moves without a click and reports success only on arrival", async () => {
  await open();
  const result = await show("memory");
  expect(screen.getByRole("heading").textContent).toBe("Memory");
  expect(result).toMatchObject({ status: "landed", id: "memory" });
  // The same conversation stays open on the new screen.
  expect(channel.close).not.toHaveBeenCalled();
  expect(last()).toEqual({ screen: "memory", phase: "hub", language: "en" });
});
it("does not claim a screen that never appeared", async () => {
  await open();
  vi.useFakeTimers();
  const answered = vi.fn();
  await act(async () => {
    void tool("show_brain_screen", { id: "senses" }).then(answered);
    await Promise.resolve();
  });
  await act(async () => void (await vi.advanceTimersByTimeAsync(5000)));
  expect(answered).not.toHaveBeenCalled();
  await act(async () => void (await vi.advanceTimersByTimeAsync(8000)));
  expect(answered).toHaveBeenCalledOnce();
  expect(answered.mock.calls[0][0]).toMatchObject({ status: "unavailable" });
});
it("follows a manual move and keeps talking", async () => {
  await open();
  await act(async () => fireEvent.click(screen.getByText("by hand")));
  expect(screen.getByRole("heading").textContent).toBe("Focus");
  expect(channel.close).not.toHaveBeenCalled();
  expect(last()).toMatchObject({ screen: "reflexes", phase: "hub" });
});
it("lets a manual move win over a pending request", async () => {
  await open();
  let arrive!: () => void;
  state.lookup = new Promise<void>((resolve) => (arrive = resolve));
  const answered = vi.fn();
  await act(async () => {
    void tool("show_brain_screen", { id: "memory" }).then(answered);
  });
  await act(async () => fireEvent.click(screen.getByText("by hand")));
  await act(async () => arrive());
  expect(answered).toHaveBeenCalledWith({ status: "cancelled", id: "memory" });
  expect(screen.getByRole("heading").textContent).toBe("Focus");
});
it("goes silent the moment play starts", async () => {
  await open();
  await show("memory");
  await act(async () => fireEvent.click(screen.getByTestId("touch-start")));
  expect(channel.close).toHaveBeenCalledOnce();
  expect(await tool("show_brain_screen", { id: "memory" })).toEqual({
    status: "inactive",
  });
});
it("ignores screen requests while muted", async () => {
  await open();
  await act(async () => fireEvent.click(screen.getByText("Mute")));
  expect(channel.mute).toHaveBeenLastCalledWith(true);
  expect(await tool("show_brain_screen", { id: "memory" })).toEqual({
    status: "inactive",
  });
  await act(async () => fireEvent.click(screen.getByText("Unmute")));
  expect(channel.mute).toHaveBeenLastCalledWith(false);
});
it("does not start while scored voice practice is running", async () => {
  state.status = "connected";
  await open();
  expect(channel.update).not.toHaveBeenCalled();
});
it("rejects invented screens and scoring requests", async () => {
  await open();
  expect(await tool("show_brain_screen", { id: "https://x" })).toEqual({
    status: "unknown",
  });
  expect(await tool("vyva_bc_migration_submit", { id: "memory" })).toEqual({
    status: "unsupported",
  });
});
it.each(["en", "es", "fr", "de", "it", "pt"])(
  "offers and explains real games in %s",
  async (language) => {
    state.language = language;
    await open();
    const list = (await tool("list_games", {})) as {
      language: string;
      games: { id: string; title: string }[];
    };
    expect(list.language).toBe(language);
    expect(list.games.length).toBeGreaterThan(8);
    expect(list.games.every((g) => g.title.trim())).toBe(true);
  },
);
