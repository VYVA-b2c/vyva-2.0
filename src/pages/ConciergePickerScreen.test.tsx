import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import ConciergePickerScreen from "./ConciergePickerScreen";
import { HOME_MASTER_THEME_STORAGE_KEY } from "@/hooks/useHomeMasterTheme";

const apiFetchMock = vi.fn();
let dismissedReminders: Record<string, string> = {};
const currentLocale = vi.hoisted(() => ({ language: "en" }));
const nudgeInbox = vi.hoisted(() => ({ needs_you: [] as unknown[], waiting: [], completed: [] }));
vi.mock("@/lib/conciergeTaskDrafts", () => ({ listConciergeTaskDrafts: async () => [] }));
vi.mock("@/lib/conciergeTaskInbox", () => ({
  fetchConciergeTaskPendingItems: async () => [],
  fetchConciergeTaskCompletedSessions: async () => [],
  buildConciergeTaskInbox: () => nudgeInbox,
}));

vi.mock("@/lib/queryClient", () => ({
  apiFetch: (url: string, options?: RequestInit) => {
    if (url.endsWith("/reminders/dismissed")) return Promise.resolve(jsonResponse(dismissedReminders));
    if (url.endsWith("/reminders/dismiss")) {
      const input = JSON.parse(String(options?.body));
      dismissedReminders[input.taskKey] = input.revision;
      return Promise.resolve(jsonResponse({ ok: true }));
    }
    return apiFetchMock(url, options);
  },
}));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (_key: string, fallback?: string) => fallback ?? _key,
  }),
}));

vi.mock("@/i18n", () => ({
  useLanguage: () => currentLocale,
}));

vi.mock("@/hooks/useVyvaVoice", () => ({
  useOptionalVyvaVoice: () => null,
}));

function LocationProbe() {
  const location = useLocation();
  return (
    <>
      <span data-testid="location-path">{location.pathname}</span>
      <span data-testid="route-state">{JSON.stringify(location.state)}</span>
    </>
  );
}

function jsonResponse(data: unknown) {
  return { ok: true, json: async () => data } as Response;
}

const configuredProfile = {
  street: "42 Calle Mayor",
  cityState: "Zamora",
  savedProviders: [
    { name: "Radio Taxi", category: "transport", isTrusted: true },
    { name: "Trusted Pharmacy", category: "pharmacy", isTrusted: true },
    { name: "Trusted Clinic", category: "doctor_clinic", isTrusted: true },
    { name: "Trusted Plumber", category: "home_service", isTrusted: true },
  ],
};

function renderPicker(
  category: "get-help" | "order-in" | "book-appointments" | "discover",
  profile: Partial<typeof configuredProfile> = configuredProfile,
  backPath = "/concierge",
  events: unknown[] = [],
) {
  apiFetchMock.mockImplementation(async (url: string) => jsonResponse(url === "/api/profile/scheduled-events" ? { events } : profile));
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = () => (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }} initialEntries={[`/concierge/${category}`]}>
        <LocationProbe />
        <Routes>
          <Route path={`/concierge/${category}`} element={<ConciergePickerScreen category={category} backPath={backPath} />} />
          <Route path="*" element={null} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
  const view = render(tree());
  return { ...view, switchLanguage: (language: string) => { currentLocale.language = language; view.rerender(tree()); } };
}

async function waitForPickerReady(testId: string) {
  await waitFor(() => expect(screen.getByTestId(testId)).not.toBeDisabled());
}

describe("ConciergePickerScreen", () => {
  it.each([
    ["fr", "Configuration nécessaire", "Ajouter l’adresse du domicile"],
    ["es", "Configuración necesaria", "Añadir dirección"],
    ["de", "Einrichtung erforderlich", "Wohnadresse hinzufügen"],
    ["it", "Configurazione necessaria", "Aggiungi indirizzo di casa"],
    ["pt", "Configuração necessária", "Adicionar morada de casa"],
  ])("localizes genuine missing-address setup in %s", async (language, heading, addressAction) => {
    const view = renderPicker("get-help", { savedProviders: [] });
    await waitForPickerReady("button-concierge-picker-home-repair");
    view.switchLanguage(language);
    fireEvent.click(screen.getByTestId("button-concierge-picker-home-repair"));
    expect(screen.getByTestId("panel-concierge-service-setup")).toHaveTextContent(heading);
    expect(screen.getByTestId("button-concierge-setup-address")).toHaveTextContent(addressAction);
  });

  beforeEach(() => {
    currentLocale.language = "en";
    sessionStorage.clear();
    dismissedReminders = {};
    nudgeInbox.needs_you = [];
    nudgeInbox.waiting = [];
    window.localStorage.setItem(HOME_MASTER_THEME_STORAGE_KEY, "light");
  });

  it("does not misreport a profile request failure as a missing address in French", async () => {
    currentLocale.language = "fr";
    apiFetchMock.mockResolvedValueOnce({ ok: false, status: 503 } as Response);
    renderPicker("get-help");
    expect(await screen.findByRole("alert")).toHaveTextContent("Impossible de charger votre profil");
    expect(screen.queryByTestId("panel-concierge-service-setup")).not.toBeInTheDocument();
    expect(screen.getByTestId("button-concierge-picker-home-repair")).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Réessayer" }));
    await waitForPickerReady("button-concierge-picker-home-repair");
    fireEvent.click(screen.getByTestId("button-concierge-picker-home-repair"));
    expect(screen.getByTestId("location-path")).toHaveTextContent("/concierge/task/new");
  });

  it.each(["es", "fr", "de", "it", "pt"])("keeps a saved address when switching to %s", async language => {
    const view = renderPicker("get-help");
    await waitForPickerReady("button-concierge-picker-home-repair");
    view.switchLanguage(language);
    fireEvent.click(screen.getByTestId("button-concierge-picker-home-repair"));
    expect(screen.queryByTestId("panel-concierge-service-setup")).not.toBeInTheDocument();
    expect(screen.getByTestId("location-path")).toHaveTextContent("/concierge/task/new");
  });

  it("prioritises attention and preserves dismissal after remounting", async () => {
    nudgeInbox.needs_you = [
      { key: "draft:one", source: "draft", title: "Plumber", continuation: { flow: "home_service", state: "draft" }, resumePath: "/concierge/task/draft" },
      { key: "pending:attention", source: "pending", title: "Plumber", continuation: { flow: "home_service", state: "needs_info" }, detailPath: "/concierge/tasks/pending/attention" },
    ];
    const view = renderPicker("get-help");
    expect(await screen.findByRole("button", { name: "2 requests to review" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss reminder" }));
    await waitFor(() => expect(screen.queryByTestId("get-help-nudge")).not.toBeInTheDocument());
    expect(dismissedReminders["pending:attention"]).toBeTruthy();
    view.unmount();
    renderPicker("get-help");
    await waitForPickerReady("button-concierge-picker-home-repair");
    expect(screen.queryByTestId("get-help-nudge")).not.toBeInTheDocument();
  });

  it("resumes a home-service draft through its existing route", async () => {
    nudgeInbox.needs_you = [{ key: "draft:one", source: "draft", title: "Plumber", continuation: { flow: "home_service", state: "draft" }, resumePath: "/concierge/task/draft" }];
    renderPicker("get-help");
    fireEvent.click(await screen.findByRole("button", { name: "Plumber: Continue request" }));
    expect(screen.getByTestId("location-path")).toHaveTextContent("/concierge/task/draft");
  });

  it("places the active home-service nudge inside the Home Repair card", async () => {
    nudgeInbox.needs_you = [{ key: "pending:attention", source: "pending", title: "Plumber", continuation: { flow: "home_service", state: "needs_info" }, detailPath: "/concierge/tasks/pending/attention" }];
    nudgeInbox.waiting = [{ key: "pending:waiting", source: "pending", title: "Electrician", continuation: { flow: "home_service", state: "waiting" }, detailPath: "/concierge/tasks/pending/waiting" }];
    renderPicker("get-help");

    expect(await screen.findByTestId("concierge-picker-options")).toBeInTheDocument();
    const homeRepairCard = screen.getByTestId("button-concierge-picker-home-repair");
    expect(await screen.findByTestId("home-repair-active-request-status")).toHaveTextContent("2 active requests");
    expect(homeRepairCard).toHaveTextContent("2 active requests");
    expect(screen.queryByTestId("get-help-requests-entry")).not.toBeInTheDocument();
    fireEvent.click(homeRepairCard);
    expect(screen.getByTestId("location-path")).toHaveTextContent("/concierge/tasks");
  });

  it("does not put a non-home-service request on the Home Repair card", async () => {
    nudgeInbox.waiting = [{ key: "pending:ride", source: "pending", title: "Ride", continuation: { flow: "ride", state: "waiting" }, detailPath: "/concierge/tasks/pending/ride" }];
    renderPicker("get-help");

    await waitForPickerReady("button-concierge-picker-home-repair");
    expect(screen.queryByTestId("home-repair-active-request-status")).not.toBeInTheDocument();
  });

  it("inherits the persisted dark theme", () => {
    window.localStorage.setItem(HOME_MASTER_THEME_STORAGE_KEY, "dark");
    renderPicker("get-help");

    expect(screen.getByTestId("concierge-picker-screen")).toHaveAttribute("data-home-master-theme", "dark");
    expect(screen.getByTestId("button-concierge-picker-home-repair")).toHaveClass("bg-transparent", "shadow-none");
    expect(screen.getByTestId("button-concierge-picker-home-repair")).not.toHaveClass("bg-white");
  });

  it("keeps light cards on the light theme", () => {
    renderPicker("get-help");

    expect(screen.getByTestId("concierge-picker-screen")).toHaveAttribute("data-home-master-theme", "light");
    expect(screen.getByTestId("button-concierge-picker-home-repair")).toHaveClass("bg-white");
  });

  it("shows the four Get Help options and routes to the home-service task", async () => {
    renderPicker("get-help");

    expect(screen.getByText("Get Help")).toBeInTheDocument();
    expect(screen.getByTestId("button-concierge-picker-home-repair")).toHaveTextContent("Home Repair");
    expect(screen.getByText("Home Repair")).toHaveClass("font-display", "text-[20px]", "font-semibold", "md:text-[24px]");
    expect(screen.getByText("Plumber, electrician, cleaning")).toHaveClass("sr-only");
    expect(screen.getByTestId("button-concierge-picker-healthcare")).toHaveTextContent("Healthcare");
    expect(screen.getByTestId("button-concierge-picker-admin-service")).toHaveTextContent("Admin Service");
    expect(screen.getByTestId("button-concierge-picker-home-care")).toHaveTextContent("Home Care");

    await waitForPickerReady("button-concierge-picker-home-repair");
    fireEvent.click(screen.getByTestId("button-concierge-picker-home-repair"));

    expect(screen.getByTestId("location-path")).toHaveTextContent("/concierge/task/new");
    expect(screen.getByTestId("route-state")).toHaveTextContent("\"kind\":\"home_service\"");
  });

  it("replaces choices with setup and restores them on back", async () => {
    renderPicker("get-help", { savedProviders: [] });
    await waitForPickerReady("button-concierge-picker-home-repair");
    fireEvent.click(screen.getByTestId("button-concierge-picker-home-repair"));
    expect(screen.getByTestId("panel-concierge-service-setup")).toBeInTheDocument();
    expect(screen.queryByTestId("concierge-picker-options")).not.toBeInTheDocument();
    expect(screen.queryByText("VYVA only asks for the details this service needs.")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("button-concierge-picker-back"));
    expect(screen.getByTestId("concierge-picker-options")).toBeInTheDocument();
    expect(screen.getByTestId("location-path")).toHaveTextContent("/concierge/get-help");
  });

  it("opens home repair discovery without requiring a trusted provider", async () => {
    renderPicker("get-help", { ...configuredProfile, savedProviders: [] });
    await waitForPickerReady("button-concierge-picker-home-repair");
    fireEvent.click(screen.getByTestId("button-concierge-picker-home-repair"));
    expect(screen.queryByRole("button", { name: "Find me another one" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("button-concierge-setup-provider")).not.toBeInTheDocument();
    expect(screen.getByTestId("location-path")).toHaveTextContent("/concierge/task/new");
    expect(screen.getByTestId("route-state")).toHaveTextContent('"kind":"home_service"');
  });

  it("shows future appointments in time order and keeps visit details collapsed", async () => {
    const visit = { event_type: "appointment", status: "upcoming", scheduled_for: "2099-01-02T10:00:00Z" };
    renderPicker("book-appointments", configuredProfile, "/concierge", [
      { ...visit, id: "2", title: "Later visit", scheduled_for: "2099-01-04T10:00:00Z" },
      { ...visit, id: "3", title: "Old visit", scheduled_for: "2020-01-04T10:00:00Z" },
      { ...visit, id: "4", title: "Taxi", event_type: "ride" },
      { ...visit, id: "5", title: "Cancelled visit", status: "cancelled" },
      { ...visit, id: "1", title: "Clinic", metadata: { location: "42 Main Street" } },
    ]);
    expect(await screen.findByText("Clinic")).toBeVisible();
    expect(screen.getByText("42 Main Street")).not.toBeVisible();
    fireEvent.click(screen.getByText("Clinic"));
    expect(screen.getByText("42 Main Street")).toBeVisible();
    expect(screen.getByText("Later visit")).not.toBeVisible();
    fireEvent.click(screen.getByText("More appointments (1)"));
    expect(screen.getByText("Later visit")).toBeVisible();
    expect(screen.queryByText(/Old visit|Cancelled visit|Taxi/)).not.toBeInTheDocument();
  });

  it("offers personal care search without an existing appointment", async () => {
    renderPicker("book-appointments");
    expect(await screen.findByText("No upcoming appointments saved.")).toBeVisible();
    await waitForPickerReady("button-concierge-picker-appointment-personal-care");
    fireEvent.click(screen.getByTestId("button-concierge-picker-appointment-personal-care"));
    expect(screen.getByTestId("route-state")).toHaveTextContent('"kind":"provider_contact"');
    expect(screen.getByTestId("route-state")).toHaveTextContent('"providerSearchMode":"personal-care"');
  });

  it("opens the government paperwork flow from Book Appointments", async () => {
    renderPicker("book-appointments");

    expect(screen.getByText("Book Appointments")).toBeInTheDocument();
    await waitForPickerReady("button-concierge-picker-appointment-admin");
    fireEvent.click(screen.getByTestId("button-concierge-picker-appointment-admin"));

    expect(screen.getByTestId("route-state")).toHaveTextContent("\"appointmentKind\":\"government\"");
  });

  it("routes Order In's Food option to the shopping helper with a groceries prefill", async () => {
    renderPicker("order-in");

    expect(screen.getByText("Order In")).toBeInTheDocument();
    await waitForPickerReady("button-concierge-picker-food");
    fireEvent.click(screen.getByTestId("button-concierge-picker-food"));

    expect(screen.getByTestId("location-path")).toHaveTextContent("/concierge/shopping");
    expect(screen.getByTestId("route-state")).toHaveTextContent("\"category\":\"groceries\"");
  });

  it("routes Discover's Safe Home option to the safe-home flow", async () => {
    renderPicker("discover");

    expect(screen.getByText("Discover")).toBeInTheDocument();
    await waitForPickerReady("button-concierge-picker-safe-home");
    fireEvent.click(screen.getByTestId("button-concierge-picker-safe-home"));

    expect(screen.getByTestId("location-path")).toHaveTextContent("/safe-home");
  });

  it("navigates back to the concierge hub", () => {
    renderPicker("get-help");

    fireEvent.click(screen.getByTestId("button-concierge-picker-back"));

    expect(screen.getByTestId("location-path")).toHaveTextContent("/concierge");
  });

  it("returns preview pickers to the unprotected preview hub", () => {
    renderPicker("get-help", configuredProfile, "/dev/concierge-canonical-preview");

    fireEvent.click(screen.getByTestId("button-concierge-picker-back"));

    expect(screen.getByTestId("location-path")).toHaveTextContent("/dev/concierge-canonical-preview");
  });

  it("shows only the missing ride setup and routes to address onboarding", async () => {
    renderPicker("order-in", { savedProviders: [{ name: "Radio Taxi", category: "transport", isTrusted: true }] });

    await waitForPickerReady("button-concierge-picker-ride");
    fireEvent.click(screen.getByTestId("button-concierge-picker-ride"));

    expect(await screen.findByTestId("panel-concierge-service-setup")).toHaveTextContent("Add home address");
    expect(screen.queryByTestId("button-concierge-setup-provider")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("button-concierge-setup-address"));
    expect(screen.getByTestId("location-path")).toHaveTextContent("/onboarding/profile/address");
  });

  it("shows only the missing pharmacy setup for OTC support", async () => {
    renderPicker("discover", { street: "42 Calle Mayor", cityState: "Zamora", savedProviders: [] });

    await waitForPickerReady("button-concierge-picker-otc-pharmacy");
    fireEvent.click(screen.getByTestId("button-concierge-picker-otc-pharmacy"));

    expect(await screen.findByTestId("panel-concierge-service-setup")).toHaveTextContent("Add trusted provider");
    expect(screen.queryByTestId("button-concierge-setup-address")).not.toBeInTheDocument();
  });
});
