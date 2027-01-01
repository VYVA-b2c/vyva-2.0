import {
  render,
  screen,
  fireEvent,
  cleanup,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { GameHistory } from "./GameHistory";
import { apiFetch } from "@/lib/queryClient";
vi.mock("@/lib/queryClient", () => ({ apiFetch: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "member" } }),
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (_: string, s: string) => s }),
}));
const data = {
  games: ["riddles_touch", "voice_practice"],
  levels: [2, 5],
  total: 11,
  size: 10,
  sessions: [
    {
      id: "s",
      game: "riddles_touch",
      played: "2026-03-28T12:00:00Z",
      level: 5,
      finished: true,
      mode: "touch",
      correct: 0,
      accuracy: 0,
    },
  ],
};
function setup() {
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <GameHistory divider="" language="en" />
    </QueryClientProvider>,
  );
}
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
it("shows zero, pages older results and resets the page when filtering", async () => {
  vi.mocked(apiFetch).mockImplementation(async (url) =>
    Response.json(
      url.includes("page=2")
        ? {
            ...data,
            sessions: [
              {
                ...data.sessions[0],
                game: "voice_practice",
                mode: "voice",
                level: null,
                correct: null,
                accuracy: null,
              },
            ],
          }
        : data,
    ),
  );
  setup();
  expect(await screen.findByText("Level 5 · 0 / 5 · 0%")).toBeVisible();
  fireEvent.click(screen.getByText("Next"));
  expect(await screen.findByText("Voice practice · Voice")).toBeVisible();
  expect(screen.queryByText(/0%/)).toBeNull();
  fireEvent.change(screen.getByRole("combobox", { name: "Game" }), {
    target: { value: "riddles_touch" },
  });
  await screen.findByText("Riddles · Touch");
  fireEvent.change(screen.getByRole("combobox", { name: "Level" }), {
    target: { value: "5" },
  });
  await waitFor(() =>
    expect(vi.mocked(apiFetch).mock.calls.at(-1)?.[0]).toBe(
      "/api/games/activity-history?page=1&game=riddles_touch&level=5",
    ),
  );
});
it("validates the local date range and clears empty filters", async () => {
  vi.mocked(apiFetch).mockImplementation(async () =>
    Response.json({ ...data, total: 0, sessions: [] }),
  );
  setup();
  await screen.findByText("No games match these filters.");
  fireEvent.change(screen.getByLabelText("From"), {
    target: { value: "2026-03-29" },
  });
  fireEvent.change(screen.getByLabelText("To"), {
    target: { value: "2026-03-28" },
  });
  expect(screen.getByRole("alert")).toBeVisible();
  fireEvent.change(screen.getByLabelText("To"), {
    target: { value: "2026-03-29" },
  });
  await screen.findByText("No games match these filters.");
  const q = new URL(
    vi.mocked(apiFetch).mock.calls.at(-1)![0],
    "https://example.test",
  ).searchParams;
  expect(q.get("from")).toBe(new Date(2026, 2, 29).toISOString());
  expect(q.get("until")).toBe(new Date(2026, 2, 30).toISOString());
  fireEvent.click(screen.getByText("Clear filters"));
  expect(screen.getByLabelText("From")).toHaveValue("");
});
it("recovers after a failed request", async () => {
  vi.mocked(apiFetch)
    .mockResolvedValueOnce(new Response("", { status: 500 }))
    .mockResolvedValueOnce(Response.json(data));
  setup();
  fireEvent.click(await screen.findByText("Try again"));
  expect(await screen.findByText("Riddles · Touch")).toBeVisible();
});
it("keeps mixed input individually filterable", async () => {
  vi.mocked(apiFetch).mockImplementation(async () =>
    Response.json({...data,sessions:[{...data.sessions[0],mode:"mixed",game:"number_memory"}]}));
  setup();
  await screen.findByText(/ · Mixed/);
  fireEvent.change(screen.getByRole("combobox",{name:"Mode"}),{target:{value:"mixed"}});
  await waitFor(()=>expect(vi.mocked(apiFetch).mock.calls.at(-1)?.[0]).toContain("mode=mixed"));
});
it("rounds fractional accuracy upward in session history", async () => {
  vi.mocked(apiFetch).mockImplementation(async () =>
    Response.json({...data, sessions: [{...data.sessions[0], accuracy: 90.01}]}));
  setup();
  expect(await screen.findByText("Level 5 · 0 / 5 · 91%")).toBeVisible();
});
