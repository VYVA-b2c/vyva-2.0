import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DetailView, InformesMain } from "./InformesScreen";

vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>();
  return {
    ...actual,
    useTranslation: () => ({
      t: (_key: string, fallbackOrValues?: string | Record<string, unknown>, values?: Record<string, unknown>) => {
        const fallback = typeof fallbackOrValues === "string" ? fallbackOrValues : _key;
        const interpolation = typeof fallbackOrValues === "object" ? fallbackOrValues : values;
        return fallback.replace(/\{\{(\w+)\}\}/g, (_match, key) => String(interpolation?.[key] ?? `{{${key}}}`));
      },
    }),
  };
});

vi.mock("@/components/VoiceActionFulfillmentPanel", () => ({
  default: () => null,
}));

function LocationProbe() {
  const location = useLocation();
  return (
    <>
      <span data-testid="location-path">{location.pathname}</span>
      <span data-testid="route-state">{JSON.stringify(location.state ?? {})}</span>
    </>
  );
}

const report: ComponentProps<typeof DetailView>["report"] = {
  id: "report-1",
  chief_complaint: "Chest discomfort",
  symptoms: ["pressure"],
  urgency: "routine",
  recommendations: ["Contact your doctor today"],
  disclaimer: "This is not emergency medical care.",
  ai_summary: null,
  next_step_label: "Talk to a doctor today",
  next_step_level: "doctor_today",
  triage_reasons: ["Chest pressure can need a same-day check."],
  watch_signs: [],
  profile_considerations: [],
  vitals_notes: [],
  scan_notes: [],
  bpm: null,
  respiratory_rate: null,
  duration_seconds: null,
  created_at: "2026-06-01T09:00:00.000Z",
};

function renderDetail(profile: unknown, reportOverride: Partial<typeof report> = {}) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        staleTime: Infinity,
        queryFn: async () => profile,
      },
    },
  });
  queryClient.setQueryData(["/api/profile"], profile);

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }} initialEntries={["/informes/report-1"]}>
        <LocationProbe />
        <DetailView report={{ ...report, ...reportOverride }} onBack={vi.fn()} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function renderMain(profile: unknown, summaryOverride: Partial<{
  latestTriage: typeof report | null;
  latestVitals: unknown;
  todayMeds: { taken: number; total: number; adherencePct: number | null };
}> = {}, brainCoachProgress: unknown = null) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        staleTime: Infinity,
        queryFn: async () => null,
      },
    },
  });
  queryClient.setQueryData(["/api/profile"], profile);
  queryClient.setQueryData(["/api/reports/vitals/history"], { readings: [] });
  queryClient.setQueryData(["/api/reports/summary"], {
    latestTriage: {
      ...report,
      recommendations: [
        "Contact your doctor today",
        "Consider visiting an urgent care center",
      ],
    },
    latestVitals: null,
    todayMeds: { taken: 0, total: 0, adherencePct: null },
    ...summaryOverride,
  });
  queryClient.setQueryData(["/api/games/progress"], brainCoachProgress);

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }} initialEntries={["/informes"]}>
        <LocationProbe />
        <InformesMain />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Informes report detail actions", () => {
  it("offers a back button to the health screen", async () => {
    renderMain(null);

    fireEvent.click(await screen.findByRole("button", { name: "informes.back" }));

    expect(screen.getByTestId("location-path")).toHaveTextContent("/health");
  });

  it("surfaces fast service actions on the reports overview latest report", async () => {
    renderMain({
      country: "ES",
      gpPhone: "+34 612 345 678",
      gpEmail: "gp@example.com",
    });

    expect(await screen.findByTestId("latest-report-service-actions")).toHaveTextContent("Care options");
    expect(screen.getByTestId("button-latest-report-service-call_gp")).toHaveAttribute("href", "tel:+34612345678");
    expect(screen.getByTestId("button-latest-report-service-email_gp")).toHaveAttribute("href", expect.stringContaining("mailto:gp@example.com"));
    expect(screen.getByTestId("button-latest-report-service-doctor_help")).toBeInTheDocument();
    expect(screen.getByTestId("button-latest-report-service-book_ride")).toBeInTheDocument();
    expect(screen.getByTestId("button-latest-report-service-schedule_appointment")).toBeInTheDocument();
  });

  it("keeps optional actions folded until a report is opened", async () => {
    renderMain(null, { todayMeds: { taken: 1, total: 3, adherencePct: 33 } });
    expect(await screen.findByTestId("reports-overview-shell")).toHaveTextContent("My Reports");
    expect(screen.getByTestId("reports-latest-grid")).toHaveClass("lg:grid-cols-2");
    const medicines = screen.getByTestId("card-medication");
    expect(medicines).not.toHaveAttribute("open");
    expect(screen.getByTestId("card-vitals")).not.toHaveAttribute("open");
    fireEvent.click(screen.getByText("Medicines"));
    expect(medicines).toHaveAttribute("open");
    fireEvent.click(screen.getByTestId("button-meds-details"));
    expect(screen.getByTestId("location-path")).toHaveTextContent("/meds/adherence-report");
    expect(screen.getByTestId("route-state")).toHaveTextContent("fromReports");
  });

  it("keeps the emergency call outside folded actions on the overview", async () => {
    renderMain({ country: "ES" }, { latestTriage: {
      ...report, next_step_level: "emergency", urgency: "urgent", next_step_label: "Call emergency services now",
    } });
    const call = await screen.findByTestId("button-latest-report-service-call_emergency");
    expect(call).toHaveAttribute("href", "tel:112");
    expect(call.closest("details")).toBeNull();
  });

  it("links Brain Coach progress into the reports overview", async () => {
    renderMain({}, {}, {
      summary: {
        totalSessions: 4,
        completedSessions: 3,
        streakDays: 2,
        bestStreakDays: 2,
        lastPlayedAt: "2026-06-02T09:00:00.000Z",
        totalDurationSeconds: 420,
      },
      today: {
        completedCount: 1,
        activityTypes: ["word_recall"],
        domains: ["memory"],
      },
      domains: [
        {
          domain: "memory",
          totalSessions: 3,
          completedSessions: 3,
          bestScore: 800,
          totalDurationSeconds: 420,
          lastPlayedAt: "2026-06-02T09:00:00.000Z",
        },
      ],
      activities: [],
      history: [],
    });

    const card = await screen.findByTestId("card-brain-coach-report");
    expect(card).toHaveTextContent("Brain Coach report");
    expect(card).toHaveTextContent("3");
    expect(card).toHaveTextContent("Memory");

    fireEvent.click(screen.getByTestId("button-open-brain-coach-report"));

    await waitFor(() => expect(screen.getByTestId("location-path")).toHaveTextContent("/informes/brain-coach"));
  });

  it("offers a single start action before any games are recorded", async () => {
    renderMain(null);
    const card = await screen.findByTestId("card-brain-coach-report");
    expect(card).toHaveTextContent("Finish a game");
    expect(screen.queryByTestId("button-open-brain-coach-report")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("button-start-brain-coach-from-reports"));
    await waitFor(() => expect(screen.getByTestId("location-path")).toHaveTextContent("/mind-memory"));
  });

  it("opens concierge from the reports overview with saved report context", async () => {
    renderMain({
      country: "ES",
      gpPhone: "+34 612 345 678",
    });

    fireEvent.click(await screen.findByTestId("button-latest-report-service-schedule_appointment"));

    await waitFor(() => expect(screen.getByTestId("location-path")).toHaveTextContent("/concierge"));
    expect(screen.getByTestId("route-state")).toHaveTextContent("\"kind\":\"appointment\"");
    expect(screen.getByTestId("route-state")).toHaveTextContent("Chest discomfort");
  });

  it("keeps the latest report card open action separate from service buttons", async () => {
    renderMain({
      gpPhone: "+34 612 345 678",
    });

    fireEvent.click(await screen.findByTestId("button-open-latest-symptom-report"));

    await waitFor(() => expect(screen.getByTestId("location-path")).toHaveTextContent("/informes/report-1"));
  });

  it("adds service actions to abnormal vitals on the reports overview", async () => {
    renderMain(
      {
        gpName: "Dr Garcia",
        gpPhone: "+34 612 345 678",
        gpEmail: "gp@example.com",
      },
      {
        latestVitals: {
          id: "vitals-1",
          bpm: 112,
          respiratory_rate: 28,
          recorded_at: "2026-06-01T10:00:00.000Z",
        },
      },
    );

    fireEvent.click(await screen.findByText("Vital signs"));
    expect(screen.getByTestId("reports-vitals-service-actions")).toHaveTextContent("Review vitals");
    expect(screen.getByTestId("button-reports-vitals-review")).toBeInTheDocument();
    expect(screen.getByTestId("button-reports-vitals-call-gp")).toHaveAttribute("href", "tel:+34612345678");
    expect(screen.getByTestId("button-reports-vitals-call-gp")).toHaveTextContent("Call Dr Garcia");
    expect(screen.getByTestId("button-reports-vitals-email-gp")).toHaveAttribute("href", expect.stringContaining("mailto:gp@example.com"));
    expect(screen.getByTestId("button-reports-vitals-email-gp")).toHaveAttribute("href", expect.stringContaining("112%20bpm"));
    expect(screen.getByTestId("button-reports-vitals-doctor")).toBeInTheDocument();
    expect(screen.getByTestId("button-reports-vitals-ride")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("button-reports-vitals-appointment"));

    await waitFor(() => expect(screen.getByTestId("location-path")).toHaveTextContent("/concierge"));
    expect(screen.getByTestId("route-state")).toHaveTextContent("\"kind\":\"appointment\"");
    expect(screen.getByTestId("route-state")).toHaveTextContent("112 bpm");
    expect(screen.getByTestId("route-state")).toHaveTextContent("28/min");
  });

  it("keeps normal vitals focused on reviewing readings", async () => {
    renderMain(
      {},
      {
        latestVitals: {
          id: "vitals-1",
          bpm: 72,
          respiratory_rate: 16,
          recorded_at: "2026-06-01T10:00:00.000Z",
        },
      },
    );

    fireEvent.click(await screen.findByTestId("button-reports-vitals-review"));

    await waitFor(() => expect(screen.getByTestId("location-path")).toHaveTextContent("/health/vitals"));
    expect(screen.queryByTestId("button-reports-vitals-doctor")).not.toBeInTheDocument();
  });

  it("adds pharmacy and clinician actions when medication is still pending", async () => {
    renderMain(
      {
        gpName: "Dr Garcia",
        gpPhone: "+34 612 345 678",
        gpEmail: "gp@example.com",
      },
      {
        todayMeds: { taken: 1, total: 3, adherencePct: 33 },
      },
    );

    fireEvent.click(await screen.findByText("Medicines"));
    const care = screen.getByTestId("reports-meds-service-actions").querySelector("summary")!;
    fireEvent.click(care);
    expect(care.parentElement).toHaveAttribute("open");
    expect(screen.getByTestId("button-reports-meds-review")).toBeInTheDocument();
    expect(screen.getByTestId("button-reports-meds-call-gp")).toHaveAttribute("href", "tel:+34612345678");
    expect(screen.getByTestId("button-reports-meds-call-gp")).toHaveTextContent("Call Dr Garcia");
    expect(screen.getByTestId("button-reports-meds-email-gp")).toHaveAttribute("href", expect.stringContaining("mailto:gp@example.com"));
    expect(screen.getByTestId("button-reports-meds-email-gp")).toHaveAttribute("href", expect.stringContaining("1%20of%203"));
    expect(screen.getByTestId("button-reports-meds-doctor")).toBeInTheDocument();
    expect(screen.getByTestId("button-reports-meds-appointment")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("button-reports-meds-refill"));

    await waitFor(() => expect(screen.getByTestId("location-path")).toHaveTextContent("/meds/refills"));
    expect(screen.getByTestId("route-state")).toHaveTextContent("{}");
  });

  it("renders direct GP call and email actions for saved recommendations", async () => {
    renderDetail({
      gpPhone: "+34 612 345 678",
      gpEmail: "gp@example.com",
    });

    const call = await screen.findByTestId("button-report-call-gp");
    const email = await screen.findByTestId("button-report-support-email_gp");

    expect(call).toHaveTextContent("Call GP");
    expect(call.closest("details")).toBeNull();
    expect(screen.getByTestId("saved-report-details")).not.toHaveAttribute("open");
    fireEvent.click(screen.getByText("Your plan"));
    expect(screen.getByTestId("card-report-plan-details")).toHaveAttribute("open");
    expect(email).toHaveAttribute("href", expect.stringContaining("mailto:gp@example.com"));
    expect(screen.getByTestId("button-report-support-doctor_help")).toBeInTheDocument();
    expect(screen.getByTestId("prototype-symptom-assessment-screen")).toHaveAttribute("data-container-contract", "flow.rounded-card");
    expect(screen.getByTestId("symptom-check-shell")).toHaveAttribute("data-stage-id", "save_share_summary");
    expect(screen.getByTestId("card-report-answer")).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { name: "Symptom check" })).toHaveLength(1);
    expect(screen.queryByTestId("symptom-presentation-save_share_summary-touch")).not.toBeInTheDocument();
    expect(screen.getByTestId("button-symptom-mode-voice")).toBeInTheDocument();
  });

  it("keeps the canonical primary GP action when saved recommendations are empty", async () => {
    renderDetail(
      {
        country: "ES",
        gpPhone: "+34 612 345 678",
        gpEmail: "gp@example.com",
      },
      {
        recommendations: [],
        triage_reasons: [],
        next_step_label: "Talk to a doctor today",
      },
    );

    expect(await screen.findByTestId("button-report-call-gp")).toHaveTextContent("Call GP");
    expect(screen.getByTestId("card-report-do-now")).toHaveTextContent("Talk to a doctor today");
    expect(screen.queryByTestId("report-support-actions")).not.toBeInTheDocument();
  });

  it("keeps saved warning signs visible with the plan and findings closed", async () => {
    renderDetail(null, { watch_signs: ["Saved warning sign"] });
    const warning = await screen.findByTestId("card-report-watch-highlight");
    expect(warning).toHaveTextContent("Saved warning sign");
    expect(warning.closest("details")).toBeNull();
    expect(screen.getByTestId("card-report-plan-details")).not.toHaveAttribute("open");
  });

  it("renders an emergency call action from a saved emergency next step", async () => {
    renderDetail(
      { country: "ES" },
      {
        urgency: "urgent",
        recommendations: [],
        triage_reasons: [],
        next_step_label: "Call emergency services now",
        next_step_level: "emergency",
      },
    );

    const emergencyCall = await screen.findByTestId("button-report-emergency");

    expect(emergencyCall).toHaveTextContent("Call 112");
    expect(screen.getByTestId("card-report-emergency")).toHaveTextContent("Call 112 now");
  });

  it("opens doctor support directly when no GP contact exists", async () => {
    renderDetail({});

    expect(await screen.findByTestId("button-report-doctor")).toHaveTextContent("Talk to doctor");
    fireEvent.click(screen.getByTestId("button-report-doctor"));

    await waitFor(() => {
      expect(screen.getByTestId("location-path")).toHaveTextContent("/health/doctor");
    });
  });
});
