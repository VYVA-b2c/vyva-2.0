import type { ReactNode } from "react";
import { it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import TouchPilot from "./TouchPilot";
import { activityLabel } from "../lib/brainCoachReport";
import { additions } from "../../server/lib/touchPilot/fixtures";
import { choicePublic } from "../../server/lib/touchPilot/project";
const state = vi.hoisted(() => ({
  game: "",
  language: "en",
  request: vi.fn(),
  navigate: vi.fn(),
}));
vi.mock("react-router-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router-dom")>()),
  useParams: () => ({ game: state.game }),
}));
vi.mock("@/hooks/useBrainCoachNavigate", () => ({
  useBrainCoachNavigate: () => state.navigate,
}));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "test" } }),
}));
vi.mock("@/i18n", () => ({
  useLanguage: () => ({
    language: state.language,
    t: (_: string, s: string) => s,
  }),
}));
vi.mock("@/hooks/useHomeMasterTheme", () => ({
  useHomeMasterTheme: () => ({ isDark: false }),
}));
vi.mock("@/lib/queryClient", () => ({
  apiFetch: state.request,
  queryClient: { invalidateQueries: vi.fn() },
}));
vi.mock("@/components/brain/BrainCoachFlowShell", () => ({
  BrainCoachFlowShell: ({ children }: { children: ReactNode }) => children,
  BrainCoachActivityShell: ({ children }: { children: ReactNode }) => children,
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
it.each(additions.filter((p) => p.level === 3))(
  "plays $id from the saved level and reports the result",
  async (p) => {
    const { id, language, activityKey, contentVersion, payload } = p;
    state.language = language;
    state.game = activityKey.replace("_touch", "").replace("_", "-");
    expect(activityLabel(activityKey, language)).toBe(
      payload.title + " · Touch",
    );
    let correct = 0;
    state.request.mockImplementation(async (_, options) => {
      const b = JSON.parse(options.body);
      const response = (data: unknown) => ({
        ok: true,
        json: async () => data,
      });
      if (b.action === "list")
        return response(
          [p, { ...p, level: 4 }].map((x) => ({ ...x, title: payload.title })),
        );
      if (b.action === "resume") return response({ level: 3 });
      if (b.action === "start")
        return response({
          attempt: "test",
          step: {
            step_index: 0,
            activity_key: activityKey,
            level: 3,
            content: {
              id,
              language,
              content_version: contentVersion,
              payload: choicePublic(activityKey, payload),
            },
          },
        });
      correct = b.trace.choices.filter(
        (x: { choice_id: string }, i: number) => x.choice_id === payload.rounds[i].answer,
      ).length;
      return response({
        saved: true,
        correct,
        total: 5,
        accuracy: correct / 5,
      });
    });
    render(<TouchPilot />);
    fireEvent.click(await screen.findByTestId("touch-start"));
    for (const [i, r] of payload.rounds.entries()) {
      await screen.findByText(r.question);
      const choice = r.choices.find((c) => (c.id === r.answer) === (i !== 0))!;
      fireEvent.click(screen.getByText(choice.value));
    }
    await screen.findByText("4 / 5");
    expect(correct).toBe(4);
  },
);
it("opens all three activities from the existing grid", async () => {
  state.language = "en";
  state.request.mockResolvedValue({
    ok: true,
    json: async () =>
      additions.map(({ id, language, activityKey, level, payload }) => ({
        id,
        language,
        activityKey,
        level,
        title: payload.title,
      })),
  });
  render(<TouchPilot hub />);
  for (const slug of ["opposites", "mental-arithmetic", "riddles"]) {
    fireEvent.click(await screen.findByTestId("brain-coach-activity-" + slug));
    expect(state.navigate).toHaveBeenCalledWith(
      "/brain-coach/think/play/" + slug,
    );
  }
});
