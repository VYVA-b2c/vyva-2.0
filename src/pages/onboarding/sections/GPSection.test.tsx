import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import GPSection from "./GPSection";
import { apiFetch, queryClient } from "@/lib/queryClient";

vi.mock("@/lib/queryClient", async () => {
  const actual = await vi.importActual<typeof import("@/lib/queryClient")>("@/lib/queryClient");
  return {
    ...actual,
    apiFetch: vi.fn(),
  };
});

vi.mock("@/components/onboarding/PlacesSearch", () => ({
  PlacesSearch: () => (
    <input
      data-testid="mock-gp-places-search"
      placeholder="Search GP surgery or practice..."
    />
  ),
}));

const apiFetchMock = vi.mocked(apiFetch);

function seedOnboardingState() {
  queryClient.clear();
  queryClient.setQueryData(["/api/onboarding/state"], {
    profile: {},
    onboardingState: {},
    account: { id: "user-1", activeProfileId: "user-1", role: "elder" },
  });
}

function renderGpSection() {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <GPSection />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("GPSection onboarding companion mode", () => {
  beforeEach(() => {
    window.localStorage.clear();
    seedOnboardingState();
    apiFetchMock.mockReset();
    apiFetchMock.mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
  });

  afterEach(() => {
    queryClient.clear();
    vi.useRealTimers();
  });

  it("keeps saved details when editing and asks before removing a GP", async () => {
    queryClient.setQueryData(["/api/onboarding/state"], {
      profile: { gp_name: "Green Clinic", gp_phone: "1234567" },
    });
    renderGpSection();
    fireEvent.click(await screen.findByTestId("button-gp-remove"));
    fireEvent.click(screen.getByText("Keep GP"));
    fireEvent.click(screen.getByTestId("button-gp-change"));
    expect(screen.getByLabelText("Doctor or practice name")).toHaveValue("Green Clinic");
    expect(screen.getByLabelText("Phone number")).toHaveValue("1234567");
    vi.useFakeTimers();
    fireEvent.change(screen.getByLabelText("Phone number"), { target: { value: "000000" } });
    vi.advanceTimersByTime(2500);
    fireEvent.click(screen.getByTestId("button-gp-cancel-change"));
    expect(screen.getByTestId("text-gp-phone")).toHaveTextContent("1234567");
    expect(apiFetchMock).not.toHaveBeenCalledWith("/api/onboarding/section/gp", expect.anything());
  });

  it("shows the shared Voice/Tactile switch without saving GP details while switching modes", async () => {
    renderGpSection();

    expect(await screen.findByTestId("onboarding-companion-mode-chip")).toBeVisible();
    expect(screen.getByTestId("button-section-companion-mode-voice")).toHaveAttribute(
      "aria-checked",
      "true",
    );

    fireEvent.click(screen.getByTestId("button-section-companion-mode-tactile"));

    await waitFor(() =>
      expect(screen.getByTestId("button-section-companion-mode-tactile")).toHaveAttribute(
        "aria-checked",
        "true",
      ),
    );
    expect(screen.getByTestId("button-gp-voice")).toBeVisible();

    expect(apiFetchMock).not.toHaveBeenCalledWith(
      "/api/onboarding/section/gp",
      expect.objectContaining({ method: "POST" }),
    );
  });
});
