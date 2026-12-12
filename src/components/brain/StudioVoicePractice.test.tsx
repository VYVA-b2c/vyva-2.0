import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { StudioVoicePractice } from "./StudioVoicePractice";

const mocks = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  language: "en",
  profileId: "profile-1",
  startVoice: vi.fn(),
  stopPracticeForProfile: vi.fn(),
}));

vi.mock("@/i18n", () => ({
  useAppLanguage: () => ({ language: mocks.language, profileId: mocks.profileId }),
}));

vi.mock("@/lib/queryClient", () => ({ apiFetch: mocks.apiFetch }));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, fallback: string) => {
      if (key === "voicePractice.controlRegion" && mocks.language === "de") return "Sprachübung";
      if (key === "voicePractice.controlStart" && mocks.language === "de") return "Sprachübung starten";
      return fallback;
    },
  }),
}));

vi.mock("@/hooks/useVyvaVoice", () => ({
  useVyvaVoice: () => ({
    isPreparing: false,
    isMicMuted: true,
    lastError: null,
    practiceManuallyMuted: false,
    practiceProfileId: null,
    setMicrophoneMuted: vi.fn(),
    startVoice: mocks.startVoice,
    status: "idle",
    stopPracticeForProfile: mocks.stopPracticeForProfile,
  }),
}));

function renderPractice() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <StudioVoicePractice />
    </QueryClientProvider>,
  );
}

describe("StudioVoicePractice", () => {
  beforeEach(() => {
    mocks.apiFetch.mockReset();
    mocks.startVoice.mockReset();
    mocks.stopPracticeForProfile.mockReset();
    mocks.profileId = "profile-1";
  });

  it.each(["de", "es", "fr", "pt"])("shows a released %s voice programme", async (language) => {
    mocks.language = language;
    mocks.apiFetch.mockResolvedValue({
      ok: true,
      json: async () => ({ enabled: true, profileId: "profile-1" }),
    });

    renderPractice();

    const region = await screen.findByRole("region", { name: language === "de" ? "Sprachübung" : "Voice practice" });
    expect(region).toHaveAttribute("lang", language);
    expect(screen.getByRole("button", { name: language === "de" ? "Sprachübung starten" : "Start voice practice" })).toBeEnabled();
    expect(mocks.apiFetch).toHaveBeenCalledWith("/api/brain-coach/practice/status");
  });

  it("uses the authenticated server profile when the language snapshot has no profile id", async () => {
    mocks.language = "de";
    mocks.profileId = null;
    mocks.apiFetch.mockResolvedValue({
      ok: true,
      json: async () => ({ enabled: true, profileId: "profile-1" }),
    });

    renderPractice();

    expect(await screen.findByRole("button", { name: "Sprachübung starten" })).toBeEnabled();
    expect(mocks.apiFetch).toHaveBeenCalledWith("/api/brain-coach/practice/status");
  });

  it("keeps the control hidden when the server release gate is closed", async () => {
    mocks.language = "de";
    mocks.apiFetch.mockResolvedValue({ ok: true, json: async () => ({ enabled: false }) });

    renderPractice();

    await waitFor(() => expect(mocks.apiFetch).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("region", { name: "Sprachübung" })).not.toBeInTheDocument();
  });
});
