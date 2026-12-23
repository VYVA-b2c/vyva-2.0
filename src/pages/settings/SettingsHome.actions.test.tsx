import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HOME_MASTER_THEME_STORAGE_KEY } from "@/hooks/useHomeMasterTheme";
import HelpSupport from "./HelpSupport";
import SettingsHome from "./SettingsHome";

const toastMock = vi.fn();
const logoutMock = vi.fn();

vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({
    data: { status: "active", tier: "plus", plan: { name: "VYVA Plus" } },
    isLoading: false,
  }),
}));

vi.mock("@/components/CanonicalDetailFlowShell", () => ({
  CanonicalDetailFlowShell: ({ children, shellContract }: { children: React.ReactNode; shellContract: { headerTitle: string } }) => <div data-testid="settings-canonical-screen"><h1>{shellContract.headerTitle}</h1>{children}</div>,
  CanonicalVoiceButton: () => <button type="button">Talk to VYVA</button>,
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ logout: logoutMock }),
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: toastMock }),
}));

vi.mock("@/i18n", () => ({
  useLanguage: () => ({
    t: (_key: string, fallback?: string) => fallback ?? _key,
  }),
}));

vi.mock("@/lib/queryClient", () => ({
  apiFetch: vi.fn(),
}));

afterEach(() => {
  window.localStorage.removeItem(HOME_MASTER_THEME_STORAGE_KEY);
  vi.useRealTimers();
  vi.restoreAllMocks();
  toastMock.mockClear();
  logoutMock.mockClear();
});

describe("SettingsHome action rows", () => {
  it("opens Help from Settings and keeps support and feedback drafts separate", () => {
    render(
      <MemoryRouter initialEntries={["/settings"]}>
        <Routes>
          <Route path="/settings" element={<SettingsHome />} />
          <Route path="/settings/help" element={<HelpSupport />} />
        </Routes>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId("button-settings-help"));
    const support = screen.getByTestId("button-settings-contact-support");
    const feedback = screen.getByTestId("button-settings-send-feedback");
    expect(support.getAttribute("href")).toMatch(/^mailto:support@vyva\.life\?subject=VYVA%20support/);
    expect(feedback.getAttribute("href")).toMatch(/^mailto:support@vyva\.life\?subject=VYVA%20app%20feedback/);
    expect(screen.getByTestId("button-settings-privacy-policy")).toHaveAttribute("href", "https://vyva.life/privacypolicy");
    expect(screen.getByTestId("button-settings-terms-of-service")).toHaveAttribute("href", "https://vyva.life/terms-of-service");
  });

  it("shows one answer at a time with the correct shortcut", () => {
    render(<MemoryRouter><HelpSupport /></MemoryRouter>);
    for (const [id, route] of [["account", "account"], ["alerts", "notifications"], ["plan", "subscription"]]) {
      fireEvent.click(screen.getByTestId("help-question-" + id));
      expect(screen.getByTestId("help-open-" + id)).toHaveAttribute("href", "/settings/" + route);
      expect(screen.getByTestId("help-open-" + id)).toBeVisible();
    }
    expect(screen.getByTestId("help-open-account")).not.toBeVisible();
    expect(screen.getByTestId("help-open-alerts")).not.toBeVisible();
  });

  it("offers manual copying if clipboard access fails", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("unavailable"));
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    try {
      render(<MemoryRouter><HelpSupport /></MemoryRouter>);
      fireEvent.click(screen.getByTestId("help-copy"));
      expect(await screen.findByText("settings.home.help.failed")).toBeVisible();
      expect(screen.getByText("support@vyva.life")).toBeVisible();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("defaults to light and remembers an explicit theme after reopening Settings", () => {
    const open = () => render(<MemoryRouter><SettingsHome /></MemoryRouter>);
    const first = open();
    const toggle = screen.getByRole("switch", { name: "Dark mode" });
    expect(toggle).not.toBeChecked();
    expect(window.localStorage.getItem(HOME_MASTER_THEME_STORAGE_KEY)).toBeNull();
    fireEvent.click(toggle);
    expect(toggle).toBeChecked();
    first.unmount();
    open();
    const saved = screen.getByRole("switch", { name: "Dark mode" });
    expect(saved).toBeChecked();
    fireEvent.click(saved);
    expect(window.localStorage.getItem(HOME_MASTER_THEME_STORAGE_KEY)).toBe("light");
  });

  it("uses the canonical Settings shell without the legacy profile hero", () => {
    render(
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }} initialEntries={["/settings"]}>
        <SettingsHome />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("settings-canonical-screen")).toHaveTextContent("Settings");
    expect(screen.queryByTestId("settings-hero")).not.toBeInTheDocument();
  });

  it("does not duplicate Profile inside Settings", () => {
    render(
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }} initialEntries={["/settings"]}>
        <SettingsHome />
      </MemoryRouter>,
    );

    expect(screen.queryByTestId("button-settings-profile")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Notifications & support" })).toBeInTheDocument();
  });

  it("turns delete account into a safe support request action", () => {
    vi.useFakeTimers();
    const clipboardWrite = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText: clipboardWrite } });

    render(
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }} initialEntries={["/settings"]}>
        <SettingsHome />
      </MemoryRouter>,
    );

    const deleteAccount = screen.getByTestId("button-settings-delete-account");
    expect(deleteAccount.tagName.toLowerCase()).toBe("button");

    fireEvent.click(deleteAccount);

    expect(clipboardWrite).toHaveBeenCalledWith("support@vyva.life");
    expect(toastMock).toHaveBeenCalledWith(expect.objectContaining({
      title: "Opening email draft",
      description: "Support email copied: support@vyva.life",
    }));
  });

  it("opens Health devices from Settings", () => {
    render(
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }} initialEntries={["/settings"]}>
        <Routes>
          <Route path="/settings" element={<SettingsHome />} />
          <Route path="/settings/health-devices" element={<div data-testid="health-devices-route">Health devices</div>} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByTestId("button-settings-health-devices"));

    expect(screen.getByTestId("health-devices-route")).toBeInTheDocument();
  });

  it("opens Trusted Help setup from Settings", () => {
    render(
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }} initialEntries={["/settings"]}>
        <Routes>
          <Route path="/settings" element={<SettingsHome />} />
          <Route path="/settings/trusted-help" element={<div data-testid="trusted-help-route">Trusted Help</div>} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByTestId("button-settings-trusted-help"));

    expect(screen.getByTestId("trusted-help-route")).toBeInTheDocument();
  });
});
