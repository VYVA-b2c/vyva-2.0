import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import MindMemoryScreen from "./MindMemoryScreen";
import { HOME_MASTER_THEME_STORAGE_KEY } from "@/hooks/useHomeMasterTheme";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { BrainCoachProgress } from "@/lib/brainCoachReport";
import type { BrainCoachEnrollmentResponse } from "@/lib/brainCoachEnrollment";

const guardPathMock = vi.hoisted(() => vi.fn());
const enrollmentMocks = vi.hoisted(() => ({
  get: vi.fn(),
  join: vi.fn(),
}));

vi.mock("@/lib/brainCoachEnrollment", () => ({
  getBrainCoachEnrollment: enrollmentMocks.get,
  joinMemoryAndFocus: enrollmentMocks.join,
}));

vi.mock("react-i18next", async (importOriginal) => ({
  ...await importOriginal<typeof import("react-i18next")>(),
  useTranslation: () => ({
    t: (_key: string, fallback?: string) => fallback ?? _key,
  }),
}));

vi.mock("@/hooks/useServiceGate", () => ({
  useServiceGate: () => ({ guardPath: guardPathMock }),
}));

vi.mock("@/components/CanonicalDetailFlowShell", () => ({
  CanonicalVoiceButton: ({ label, testId }: { label?: string; testId?: string }) => (
    <button type="button" data-testid={testId}>
      {label}
    </button>
  ),
}));

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="current-route">{location.pathname}</div>;
}

function renderMindMemory(progress?: BrainCoachProgress, enrollment?: BrainCoachEnrollmentResponse, counts: Record<string,number> = { memory:11, focus:6, logic:6, growth:1 }) {
  enrollmentMocks.get.mockResolvedValue(enrollment ?? { enrollment: null, self_enrollable: false });
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        staleTime: Infinity,
        queryFn: async () => progress ?? {},
      },
    },
  });
  queryClient.setQueryData(["/api/games/bank-counts"], counts);
  if (progress) queryClient.setQueryData(["/api/games/progress"], progress);
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/mind-memory"]}>
        <Routes>
          <Route path="/mind-memory" element={<MindMemoryScreen />} />
          <Route path="*" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("MindMemoryScreen", () => {
  beforeEach(() => {
    guardPathMock.mockClear();
    enrollmentMocks.get.mockReset();
    enrollmentMocks.join.mockReset();
    window.localStorage.setItem(HOME_MASTER_THEME_STORAGE_KEY, "light");
  });

  it("shows four Brain Coach categories and their central bank counts", () => {
    renderMindMemory();

    expect(screen.getByTestId("mind-memory-canonical-topbar")).toHaveTextContent("Brain Coach");
    expect(screen.getByTestId("mind-memory-master-layout")).toHaveAttribute("data-flow-id", "brain_coach.activity_session");
    expect(screen.getByTestId("mind-memory-master-layout")).toHaveAttribute("data-registry-scene", "brain_coach.activity_session.main");
    expect(screen.getByTestId("mind-memory-master-layout")).toHaveAttribute("data-home-master-theme", "light");
    expect(screen.getByTestId("mind-memory-cards")).toHaveAttribute("data-card-layout", "canonical-health-hub-grid");
    expect(screen.queryByText("Choose a skill")).not.toBeInTheDocument();
    expect(screen.queryByText("Cognitive Assessment")).not.toBeInTheDocument();

    const expectedCards = [
      ["card-mind-memory-strengthen-memory", "Boost Memory", "11 games", "bridge"],
      ["card-mind-memory-train-reflexes", "Sharpen Focus", "6 games", "pulse"],
      ["card-mind-memory-boost-focus", "Think & Plan", "6 games", "knobs"],
      ["card-mind-memory-sharpen-senses", "Find Calm", "1 game", "signal"],
    ] as const;

    for (const [testId, title, count, iconAccent] of expectedCards) {
      expect(screen.getByTestId(testId)).toHaveAttribute("data-vyva-card-layout", "canonical-menu");
      expect(screen.getByTestId(testId)).toHaveTextContent(title);
      expect(screen.getByTestId(`${testId}-status`)).toHaveTextContent(count);
      expect(screen.getByTestId(testId)).toHaveAccessibleDescription(count);
      expect(screen.getByTestId(testId).querySelector(`[data-vyva-icon-tile="${iconAccent}"]`)).toBeInTheDocument();
      expect(screen.getByText(title)).toHaveClass("font-display", "text-[20px]", "font-semibold", "md:text-[24px]");
    }

    expect(screen.queryByText("Memory and recall")).not.toBeInTheDocument();
    expect(screen.queryByText("Attention and response")).not.toBeInTheDocument();
    expect(screen.queryByText("Planning and rules")).not.toBeInTheDocument();
    expect(screen.queryByText("Calm and sensory awareness")).not.toBeInTheDocument();
  });

  it("opens the progress report from the dashboard", async () => {
    renderMindMemory();
    fireEvent.click(screen.getByRole("button", { name: "My progress" }));
    expect(await screen.findByTestId("current-route")).toHaveTextContent("/informes/brain-coach");
  });

  it("uses the canonical dark surfaces when the saved theme is dark", () => {
    window.localStorage.setItem(HOME_MASTER_THEME_STORAGE_KEY, "dark");
    renderMindMemory();

    expect(screen.getByTestId("mind-memory-master-layout")).toHaveAttribute("data-home-master-theme", "dark");
    expect(screen.getByTestId("card-mind-memory-strengthen-memory")).toHaveClass("border-white/15", "bg-white/[0.065]");
  });

  it("uses changed bank totals including zero, without substituting menu sizes", () => {
    renderMindMemory(undefined, undefined, { memory: 0, focus: 9, logic: 3, growth: 2 });
    expect(screen.getByTestId("card-mind-memory-strengthen-memory-status")).toHaveTextContent("0 games");
    expect(screen.getByTestId("card-mind-memory-train-reflexes-status")).toHaveTextContent("9 games");
    expect(screen.getByTestId("card-mind-memory-boost-focus-status")).toHaveTextContent("3 games");
    expect(screen.getByTestId("card-mind-memory-sharpen-senses-status")).toHaveTextContent("2 games");
  });

  it("keeps navigation available without inventing counts on missing data", () => {
    renderMindMemory(undefined, undefined, {});
    expect(screen.getByTestId("card-mind-memory-strengthen-memory-status")).toHaveTextContent("—");
    expect(screen.getByTestId("card-mind-memory-strengthen-memory")).toBeEnabled();
  });

  it("keeps game counts visible and includes recent scores in the accessible descriptions", () => {
    renderMindMemory({
      history: [
        { activityType: "word_recall", domain: "memory", completed: true, score: 840, difficulty: 6, playedAt: "2026-09-24T10:00:00.000Z" },
        { activityType: "sequence_memory", domain: "attention", completed: true, score: 610, difficulty: 3, playedAt: "2026-09-24T09:00:00.000Z" },
      ],
    });

    expect(screen.getByTestId("card-mind-memory-strengthen-memory-status")).toHaveTextContent("11 games");
    expect(screen.getByTestId("card-mind-memory-strengthen-memory")).toHaveAccessibleDescription("11 games Last score 840. Played at level 6.");
    expect(screen.getByTestId("card-mind-memory-train-reflexes")).toHaveAccessibleDescription("6 games Last score 610. Played at level 3.");
    expect(screen.getByTestId("card-mind-memory-boost-focus-status")).toHaveTextContent("6 games");
    expect(screen.getByTestId("card-mind-memory-sharpen-senses-status")).toHaveTextContent("1 game");
  });

  it.each([
    ["card-mind-memory-strengthen-memory", "/brain-coach/remember"],
    ["card-mind-memory-train-reflexes", "/brain-coach/focus"],
    ["card-mind-memory-boost-focus", "/brain-coach/think"],
    ["card-mind-memory-sharpen-senses", "/brain-coach/calm"],
  ])("routes %s to its existing module", (testId, route) => {
    renderMindMemory();

    fireEvent.click(screen.getByTestId(testId));
    expect(screen.getByTestId("current-route")).toHaveTextContent(route);
  });

  it("lets an eligible member self-enroll and opens the program", async () => {
    const joined: BrainCoachEnrollmentResponse = {
      self_enrollable: true,
      enrollment: {
        id: "enrollment-1",
        program_key: "memory_and_focus",
        state: "active",
        sessions_completed: 0,
        started_at: "2026-12-09T12:00:00.000Z",
        name: "Memory and Focus",
        sessions_week: 4,
        session_target: 32,
        minutes: 7,
      },
    };
    enrollmentMocks.join.mockResolvedValue(joined);
    renderMindMemory(undefined, { enrollment: null, self_enrollable: true });

    fireEvent.click(await screen.findByTestId("card-brain-coach-self-enroll"));

    await waitFor(() => expect(enrollmentMocks.join).toHaveBeenCalledTimes(1));
    expect(await screen.findByTestId("current-route")).toHaveTextContent("/brain-coach/program/memory_and_focus");
  });

  it("opens an existing self-enrolled program without enrolling again", async () => {
    renderMindMemory(undefined, {
      self_enrollable: true,
      enrollment: {
        id: "enrollment-1",
        program_key: "memory_and_focus",
        state: "active",
        sessions_completed: 3,
        started_at: "2026-12-09T12:00:00.000Z",
        name: "Memory and Focus",
        sessions_week: 4,
        session_target: 32,
        minutes: 7,
      },
    });

    const program = await screen.findByTestId("card-brain-coach-active-program");
    expect(program).toHaveTextContent("Continue");
    expect(screen.getByTestId("mind-memory-cards")).not.toContainElement(program);
    fireEvent.click(program);

    expect(screen.getByTestId("current-route")).toHaveTextContent("/brain-coach/program/memory_and_focus");
    expect(enrollmentMocks.join).not.toHaveBeenCalled();
  });
});
