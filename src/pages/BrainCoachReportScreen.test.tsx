import { formatBrainCoachDuration } from "@/lib/brainCoachReport";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import BrainCoachReportScreen from "./BrainCoachReportScreen";

vi.mock("@/lib/queryClient", () => ({ apiFetch: async () => Response.json({
  sessions:[], games:[], levels:[], total:0, size:10,
}) }));
const viewer = vi.hoisted(() => ({ id: "fixture", activeProfileId: "fixture", activeProfileRole: "elder" }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: viewer }) }));

const translationState = vi.hoisted(() => ({ language: "en" }));

vi.mock("@/i18n", () => ({
  useAppLanguage: () => ({ language: translationState.language }),
}));

vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>();
  return {
    ...actual,
    useTranslation: () => ({
      i18n: { language: translationState.language, resolvedLanguage: translationState.language },
      t: (_key: string, fallbackOrValues?: string | Record<string, unknown>, values?: Record<string, unknown>) => {
        const localized = translationState.language === "es" ? {
          "reports.brainCoach.today": "Hoy",
          "reports.brainCoach.yesterday": "Ayer",
          "reports.brainCoach.areas.memory": "Memoria",
        }[_key] : undefined;
        const fallback = typeof fallbackOrValues === "string"
          ? localized ?? fallbackOrValues
          : _key === "reports.brainCoach.gamesCount"
            ? Number(fallbackOrValues?.count) === 1 ? "{{count}} game" : "{{count}} games"
            : _key;
        const interpolation = typeof fallbackOrValues === "object" ? fallbackOrValues : values;
        return fallback.replace(/\{\{(\w+)\}\}/g, (_match, key) => String(interpolation?.[key] ?? `{{${key}}}`));
      },
    }),
  };
});

function LocationProbe() {
  const location = useLocation();
  return <span data-testid="location-path">{location.pathname}</span>;
}

const progress = {
  summary: {
    totalSessions: 5,
    completedSessions: 4,
    streakDays: 3,
    bestStreakDays: 3,
    lastPlayedAt: "2026-06-02T09:00:00.000Z",
    totalDurationSeconds: 720,
  },
  today: {
    completedCount: 1,
    activityTypes: ["word_recall"],
    domains: ["memory"],
  },
  domains: [
    {
      domain: "memory",
      totalSessions: 4,
      completedSessions: 4,
      bestScore: 900,
      totalDurationSeconds: 720,
      lastPlayedAt: "2026-06-02T09:00:00.000Z",
    },
  ],
  activities: [
    {
      activityType: "word_recall",
      totalSessions: 4,
      completedSessions: 4,
      bestScore: 900,
      totalDurationSeconds: 720,
      lastPlayedAt: "2026-06-02T09:00:00.000Z",
    },
  ],
  history: [
    {
      id: "session-1",
      activityType: "word_recall",
      domain: "memory",
      difficulty: 1,
      completed: true,
      score: 900,
      accuracyPct: 100,
      durationSeconds: 180,
      playedAt: "2026-06-02T09:00:00.000Z",
    },
  ],
  performance: {
    areas: [{
      area: "memory",
      status: "usual",
      sessionsInWindow: 3,
      weekly: Array.from({ length: 8 }, (_, index) => ({ weekStart: `2026-05-${10 + index}`, value: index < 5 ? null : 0 })),
    }],
    relaxationMinutes: 4,
    generatedAt: "2026-06-02T10:00:00.000Z",
  },
};

function renderReport(data: unknown = progress) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        staleTime: Infinity,
        queryFn: async () => data,
      },
    },
  });
  queryClient.setQueryData(["/api/games/progress?exercises=1&history=1", viewer.id, viewer.activeProfileId, viewer.activeProfileRole], data);

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/informes/brain-coach"]}>
        <LocationProbe />
        <BrainCoachReportScreen />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  translationState.language = "en";
  Object.defineProperty(navigator, "share", { configurable: true, value: undefined });
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
});

describe("BrainCoachReportScreen", () => {
  it("shows area status and counts without duplicate stats, sparklines, or scores when the flag is on", async () => {
    const { container } = renderReport();

    expect(await screen.findByTestId("brain-coach-report-shell")).toHaveTextContent("My progress");
    expect(screen.getByTestId("brain-coach-facts")).toHaveTextContent("4");
    expect(screen.getByTestId("brain-coach-next-steps")).not.toHaveTextContent("Protect the streak");
    const areas = screen.getByTestId("brain-coach-performance");
    const recent = screen.getByTestId("brain-coach-recent-sessions");
    expect(areas).not.toHaveAttribute("open");
    expect(recent).not.toHaveAttribute("open");
    fireEvent.click(screen.getByText("Practice by area"));
    expect(areas).toHaveAttribute("open");
    fireEvent.click(screen.getByText("Recent games"));
    expect(recent).toHaveAttribute("open");
    expect(screen.getByTestId("brain-coach-performance-memory")).toHaveTextContent("Memory");
    expect(screen.getByTestId("brain-coach-performance-memory")).toHaveTextContent("4 games");
    expect(screen.getByTestId("brain-coach-performance-memory")).toHaveTextContent("Usual for you");
    expect(screen.getByText("Compared only with your own recent games.")).toBeInTheDocument();
    expect(screen.getByTestId("brain-coach-performance")).toHaveTextContent("Relaxation this week: 4 min");
    expect(screen.queryByTestId("brain-coach-report-stats")).not.toBeInTheDocument();
    expect(screen.queryByTestId("brain-coach-domain-grid")).not.toBeInTheDocument();
    expect(container.querySelector('svg[viewBox="0 0 104 28"]')).not.toBeInTheDocument();
    expect(screen.getByTestId("brain-coach-recent-sessions")).not.toHaveTextContent("900");
    expect(screen.getByTestId("brain-coach-recent-sessions")).not.toHaveTextContent("100%");
  });

  it("shows building as plain secondary text rather than a status pill", async () => {
    renderReport({
      ...progress,
      performance: {
        ...progress.performance,
        areas: [{ ...progress.performance.areas[0], status: "building" }],
      },
    });

    const building = await screen.findByText("Learning your usual level");
    expect(building.tagName).toBe("P");
    expect(building).toHaveClass("text-[16px]");
    expect(building).not.toHaveClass("rounded-full");
  });

  it("shows building text for every listed area missing a performance entry", async () => {
    renderReport({
      ...progress,
      domains: [
        ...progress.domains,
        { ...progress.domains[0], domain: "language", completedSessions: 1 },
      ],
    });

    expect(await screen.findByTestId("brain-coach-performance-language")).toHaveTextContent("Language");
    expect(screen.getByTestId("brain-coach-performance-language")).toHaveTextContent("Learning your usual level");
  });

  it("shows area game counts without performance language when the flag is off", async () => {
    renderReport({ ...progress, performance: undefined });

    expect(await screen.findByTestId("brain-coach-performance-memory")).toHaveTextContent("4 games");
    expect(screen.queryByText("Usual for you")).not.toBeInTheDocument();
    expect(screen.queryByText("Compared only with your own recent games.")).not.toBeInTheDocument();
  });

  it("offers a clear start state when no games are recorded", async () => {
    renderReport(null);

    expect(await screen.findByText("Ready for your first game")).toBeInTheDocument();
    expect(screen.queryByTestId("brain-coach-facts")).not.toBeInTheDocument();
    expect(screen.queryByTestId("brain-coach-performance")).not.toBeInTheDocument();
    expect(screen.queryByTestId("brain-coach-recent-sessions")).not.toBeInTheDocument();
    expect(screen.getByTestId("button-start-brain-coach-games")).toHaveTextContent("Start a game");
    expect(screen.queryByTestId("button-copy-brain-coach-report")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("button-start-brain-coach-games"));

    await waitFor(() => expect(screen.getByTestId("location-path")).toHaveTextContent("/mind-memory"));
  });

  it("localizes recent game day, time, and area labels", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-02T12:00:00"));
    translationState.language = "es";
    renderReport({
      ...progress,
      history: [
        { ...progress.history[0], id: "today", playedAt: "2026-06-02T09:00:00" },
        { ...progress.history[0], id: "yesterday", playedAt: "2026-06-01T10:00:00" },
        { ...progress.history[0], id: "older", playedAt: "2026-05-31T11:00:00" },
      ],
    });

    const recent = await screen.findByTestId("brain-coach-recent-sessions");
    expect(recent).toHaveTextContent("Hoy, 09:00 · Memoria");
    expect(recent).toHaveTextContent("Ayer, 10:00 · Memoria");
    expect(recent).toHaveTextContent(/31 may.*11:00 · Memoria/i);
  });

  it("shares with the device share sheet when available", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "share", { configurable: true, value: share });
    renderReport({...progress,exercises});

    fireEvent.click(await screen.findByTestId("button-copy-brain-coach-report"));
    await waitFor(() => expect(share).toHaveBeenCalledWith(expect.objectContaining({ text: expect.stringContaining("VYVA Brain Coach report") })));
    expect(JSON.stringify(share.mock.calls)).not.toMatch(/76%|92%|1 [/] 3|Exercise results|Higher in the last 3|practice-baseline/);
  });

  it("does not copy the report when native sharing is cancelled", async () => {
    const shareError = new Error("Share cancelled");
    shareError.name = "AbortError";
    const share = vi.fn().mockRejectedValue(shareError);
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "share", { configurable: true, value: share });
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    renderReport();

    fireEvent.click(await screen.findByTestId("button-copy-brain-coach-report"));
    await waitFor(() => expect(share).toHaveBeenCalled());
    expect(writeText).not.toHaveBeenCalled();
  });

  it("falls back to copying the family summary when native sharing is unavailable", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    renderReport();

    fireEvent.click(await screen.findByTestId("button-copy-brain-coach-report"));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringContaining("VYVA Brain Coach report")));
  });
});

it("shows server-scored Touch results separately from Voice, including zero scores", async () => {
  translationState.language = "es";
  const base = { ...progress.history[0], source: "think_touch", domain: "executive_function", difficulty: 2 };
  renderReport({
    ...progress,
    history: [
      { ...base, id: "odd", activityType: "odd_one_out_touch", score: 0, accuracyPct: 0 },
      { ...base, id: "numbers", activityType: "number_sequence_touch", score: 4, accuracyPct: 80 },
      { ...base, id: "voice", activityType: "voice_practice", source: "voice" },
    ],
  });
  const recent = await screen.findByTestId("brain-coach-recent-sessions");
  expect(recent).toHaveTextContent("¿Cuál sobra? · Touch");
  expect(recent).toHaveTextContent("Series numéricas · Touch");
  expect(recent).toHaveTextContent("Level 2 · 0 / 5 · 0%");
  expect(recent).toHaveTextContent("Level 2 · 4 / 5 · 80%");
  expect(recent).toHaveTextContent("Voice practice");
});

const exercises = { truncated:true, rows:[
  {activity:"word_recall",mode:"touch",level:3,metric:"percent",value:76,at:"2026-03-02T12:00:00Z"},
  {activity:"number_memory",mode:"touch",level:2,metric:"percent",value:92,at:"2026-03-02T11:00:00Z"},
  {activity:"number_memory",mode:"voice",level:2,metric:"points",value:1,possible:3,at:"2026-03-01T12:00:00Z",
    trend:{version:"practice-baseline-v1",status:"higher",reference:0.4,recent:0.8,recentCount:3,sessions:8},
    previous:{at:"2026-02-01T12:00:00Z",value:0}},
  {activity:"curious_minds",mode:"voice",level:null,metric:"participation",at:"2026-02-28T12:00:00Z"},
  {activity:"number_memory",mode:"mixed",level:2,metric:"unscored",at:"2026-02-27T12:00:00Z"},
]};

describe("my exercise results",()=>{
  it("filters by exercise and keeps each input mode separate",async()=>{
    renderReport({...progress,exercises});
    fireEvent.click(screen.getByText("Full history"));
    expect(await screen.findByText("76%")).toBeTruthy();
    fireEvent.click(screen.getByText("Filters"));
    fireEvent.change(screen.getByRole("combobox",{name:"Game"}),{target:{value:"number_memory"}});
    expect(screen.queryByText("76%")).toBeNull();
    expect(screen.getByText("92%")).toBeTruthy();
    fireEvent.click(screen.getByRole("button",{name:"Voice"}));
    expect(screen.queryByText("92%")).toBeNull();
    expect(screen.getByText("1 / 3")).toBeTruthy();
    fireEvent.click(screen.getByText(/Higher in the last 3/));
    expect(screen.getByText("First 5").parentElement).toHaveTextContent("40%");
  expect(screen.getByText("Recent (3)").parentElement).toHaveTextContent("80%");
    expect(screen.getByText(/Previous comparable round.*0 \/ 3/)).toBeTruthy();
    expect(screen.getByText("Participation only")).toBeTruthy();
    fireEvent.click(screen.getByRole("button",{name:"Mixed"}));
    expect(screen.queryByText(/Higher in the last 3/)).toBeNull();
    expect(screen.getByText("No score")).toBeTruthy();
    expect(screen.getByText(/Recent results only/,{selector:"summary"})).toBeTruthy();
  });
  it("localizes exercise results",async()=>{
    translationState.language="es";
    renderReport({...progress,exercises});
    fireEvent.click(screen.getByText("Historial completo"));
    expect(await screen.findByRole("button",{name:"Voz"})).toBeTruthy();
  });
  it("keeps details off a family profile even with a populated response",async()=>{
    viewer.activeProfileId="relative";
    try {
      renderReport({...progress,exercises});
      await screen.findByTestId("button-copy-brain-coach-report");
      fireEvent.click(screen.getByText("Full history"));
      await screen.findByText("No games match these filters.");
      expect(screen.queryByText("Exercise results")).toBeNull();
    } finally { viewer.activeProfileId="fixture"; }
  });
  it("keeps the existing report available on a details error",async()=>{
    renderReport({...progress,exercisesUnavailable:true});
    fireEvent.click(screen.getByText("Full history"));
    expect(await screen.findByText(/Results unavailable/)).toBeTruthy();
    expect(screen.getByTestId("button-copy-brain-coach-report")).toBeTruthy();
  });
});

it("shows Listen Closely points separately from zero accuracy", async () => {
  renderReport({...progress,exercises:{truncated:false,rows:[
    {activity:"listen_closely",mode:"touch",level:5,metric:"points",value:300,possible:1000,accuracyPct:0,at:"2026-03-02T12:00:00Z"},
  ]}});
  fireEvent.click(screen.getByText("Full history"));
  expect(await screen.findByText("300 / 1,000")).toBeTruthy();
  expect(screen.getByText("Accuracy 0%")).toBeTruthy();
});

it("rounds exercise results, comparisons and trends upward for display", async () => {
  renderReport({...progress, exercises:{truncated:false, rows:[
    {activity:"number_trails",mode:"touch",level:3,metric:"points",value:945,possible:1000,accuracyPct:90.91,at:"2026-03-02T12:00:00Z"},
    {activity:"word_recall",mode:"touch",level:3,metric:"percent",value:86.01,at:"2026-03-02T11:00:00Z",
      previous:{at:"2026-02-01T12:00:00Z",value:79.1},
      trend:{version:"practice-baseline-v1",status:"higher",reference:0.07,recent:0.801,recentCount:3,sessions:8}},
  ]}});
  fireEvent.click(screen.getByText("Full history"));
  expect(await screen.findByText("945 / 1,000")).toBeTruthy();
  expect(screen.getByText("Accuracy 91%")).toBeTruthy();
  expect(screen.getByText("87%")).toBeTruthy();
  expect(screen.getByText(/Previous comparable round.*80%/)).toBeTruthy();
  expect(screen.getByText("First 5").parentElement).toHaveTextContent("7%");
  expect(screen.getByText("Recent (3)").parentElement).toHaveTextContent("81%");
});

it("keeps missing values absent and rounds recent accuracy up", async () => {
  const base = { ...progress.history[0], source: "think_touch", difficulty: 2 };
  renderReport({...progress, history:[
    {...base, id:"odd", activityType:"odd_one_out_touch", score:null, accuracyPct:null},
    {...base, id:"seq", activityType:"number_sequence_touch", score:4, accuracyPct:80.01},
  ]});
  const recent = await screen.findByTestId("brain-coach-recent-sessions");
  expect(recent).toHaveTextContent("Level 2 · 4 / 5 · 81%");
  expect(recent).not.toHaveTextContent("0 / 5");
  expect(recent).not.toHaveTextContent("0%");
});

it("rounds partial minutes upward in the report summary", () => {
  expect(formatBrainCoachDuration(61)).toBe("2 min");
  expect(formatBrainCoachDuration(3601)).toBe("1 hr 1 min");
});

it("uses one result list with local dates, level, mode and reset", async () => {
  renderReport({...progress,exercises});
  fireEvent.click(screen.getByText("Full history"));
  await screen.findByText("76%");
  expect(screen.queryByRole("button",{name:"Sessions"})).toBeNull();
  expect(screen.queryByRole("button",{name:"Exercise results"})).toBeNull();
  fireEvent.click(screen.getByText("Filters"));
  fireEvent.change(screen.getByRole("combobox",{name:"Level"}),{target:{value:"3"}});
  expect(screen.queryByText("92%")).toBeNull();
  fireEvent.change(screen.getByLabelText("From"),{target:{value:"2026-03-05"}});
  expect(screen.getByText("No games match these filters.")).toBeVisible();
  fireEvent.change(screen.getByLabelText("To"),{target:{value:"2026-03-01"}});
  expect(screen.getByRole("alert")).toHaveTextContent("Choose an end date");
  fireEvent.click(screen.getByRole("button",{name:"Clear filters"}));
  expect(screen.getByText("92%")).toBeVisible();
  expect(screen.getByText("1 / 3")).toBeVisible();
});

it("filters the unified chart and keeps every rounded result in a repeated group", async () => {
  const item = {activity:"sequence_memory",mode:"touch",level:6,metric:"percent",value:87.5,at:"2026-03-02T11:00:00Z"};
  renderReport({...progress,exercises:{truncated:false,rows:[
    item,{...item,level:5,value:71.4,at:"2026-03-02T10:59:00Z"},
    {...item,activity:"number_memory",mode:"voice",value:0},
  ]}});
  fireEvent.click(screen.getByText("Full history"));
  const chart = await screen.findByRole("figure");
  expect(chart).toHaveTextContent("3");
  expect(screen.queryByRole("combobox")).toBeNull();
  fireEvent.click(screen.getByText(/2 rounds/));
  expect(screen.getByText("88%")).toBeVisible();
  expect(screen.getByText("72%")).toBeVisible();
  expect(screen.getByText("0%")).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:"Touch"}));
  expect(screen.queryByText("0%")).toBeNull();
  expect(chart).toHaveTextContent("2");
});
