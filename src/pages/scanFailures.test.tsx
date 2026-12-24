import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { translate } from "@/i18n";
import ActivityScreen from "./ActivityScreen";
import HealthScreen, { visualScanServiceActionKindsFor } from "./HealthScreen";
import SafeHomeScreen from "./SafeHomeScreen";

const { apiFetchMock } = vi.hoisted(() => ({ apiFetchMock: vi.fn() }));

vi.mock("@/lib/queryClient", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/queryClient")>(),
  apiFetch: apiFetchMock,
}));
vi.mock("@/contexts/ProfileContext", () => ({ useProfile: () => ({ firstName: "Ana", profile: null }) }));
vi.mock("@/hooks/useServiceGate", () => ({
  serviceForPath: () => undefined,
  useServiceGate: () => ({ guardPath: vi.fn(), canUseService: () => true, readiness: { services: {} } }),
}));
vi.mock("@/hooks/useDoctorVoice", () => ({
  useDoctorVoice: () => ({ stopDoctorVoice: vi.fn(), status: "idle", transcript: "", sendUserMessage: vi.fn() }),
}));
vi.mock("@/hooks/useVoiceActionFulfillment", () => ({
  useVoiceActionFulfillment: () => ({
    action: null, isActiveActionAccepted: false, acceptActiveAction: vi.fn(), completeActiveAction: vi.fn(), payloadValue: () => "",
  }),
}));
vi.mock("@/components/VoiceHero", () => ({ default: () => null }));
vi.mock("@/components/VyvaSessionCta", () => ({ default: () => null }));
vi.mock("@/lib/showVyvaEvidence", () => ({
  prepareShowVyvaEvidenceFile: vi.fn(async () => ({
    dataUrl: "data:image/png;base64,AAAA", fileName: "photo.png", mimeType: "image/png", kind: "image",
  })),
  reviewShowVyvaVisualEvidence: vi.fn(),
}));
// The capture preview is covered elsewhere; here it only submits the item.
vi.mock("@/components/ShowVyvaCaptureCoach", () => ({
  default: ({ evidence, onUse }: { evidence: unknown; onUse: (evidence: unknown) => void }) => (
    <button data-testid="submit-capture" onClick={() => onUse(evidence)} />
  ),
}));

function renderScreen(screenElement: ReactElement, path: string, history: Record<string, unknown> = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, queryFn: async ({ queryKey }) => history[String(queryKey[0])] ?? null } },
  });
  return render(
    <QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}>{screenElement}</MemoryRouter></QueryClientProvider>,
  );
}

function choosePhoto(testId: string) {
  fireEvent.change(screen.getByTestId(testId), {
    target: { files: [new File(["x"], "photo.png", { type: "image/png" })] },
  });
}

const failures: Array<[string, () => void]> = [
  ["the request fails", () => apiFetchMock.mockRejectedValue(new Error("offline"))],
  ["the server errors", () => apiFetchMock.mockResolvedValue({ ok: false, status: 500, json: async () => ({}) })],
  ["the server reports a failed analysis", () => apiFetchMock.mockResolvedValue({
    ok: true, status: 200, json: async () => ({ riskLevel: "Safe", severity: "Minor", resultTitle: "x", advice: "x", hazards: [], isFallback: true }),
  })],
];

describe("a failed photo check is never shown as reassuring", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    Element.prototype.scrollIntoView = vi.fn();
  });

  it.each(failures)("home safety screen: %s", async (_name, arrange) => {
    arrange();
    renderScreen(<SafeHomeScreen />, "/safe-home", { "/api/home-scan/history": [] });
    choosePhoto("input-home-scan-file");
    fireEvent.click(await screen.findByTestId("submit-capture"));
    expect(await screen.findByTestId("section-home-scan-result")).toHaveTextContent("Not enough information");
  });

  it.each(failures)("health screen: %s", async (_name, arrange) => {
    arrange();
    renderScreen(<HealthScreen />, "/health", { "/api/wound-scan/history": [] });
    choosePhoto("input-wound-photo");
    fireEvent.click(await screen.findByTestId("submit-capture"));
    expect((await screen.findAllByText("Not enough information")).length).toBeGreaterThan(0);
  });

  it("activity screen: the photo cannot be checked", async () => {
    vi.stubGlobal("Image", class {
      onerror?: () => void;
      set src(_value: string) { queueMicrotask(() => this.onerror?.()); }
    });
    URL.createObjectURL = vi.fn(() => "blob:x");
    renderScreen(<ActivityScreen />, "/activity");
    choosePhoto("input-home-scan-file-activity");
    await waitFor(() => expect(screen.getByTestId("text-home-scan-risk-activity")).toHaveTextContent("Not checked"));
    vi.unstubAllGlobals();
  });

  it("saved scans with an unrecognised level are not labelled Safe", async () => {
    const scan = { id: "s1", risk_level: "Unknown", result_title: "Blurred", hazards: [], advice: "Retake.", scanned_at: "2026-12-01T10:00:00Z" };
    renderScreen(<SafeHomeScreen />, "/safe-home", { "/api/home-scan/history": [scan] });
    expect(await screen.findByTestId("text-home-scan-risk-s1")).toHaveTextContent("Not checked");
  });

  it("offers a clinician after a failed wound check in any language, but not for a real Minor result", () => {
    const advice = translate("es", "health.scanWound.errorAdvice");
    expect(visualScanServiceActionKindsFor({ severity: "Unknown", resultTitle: "x", advice })).toContain("doctor_help");
    expect(visualScanServiceActionKindsFor({ severity: "Minor", resultTitle: "Small scratch", advice: "Keep it clean." })).toEqual([]);
  });

  it("translates the label in every app language", () => {
    for (const [language, label] of Object.entries({
      en: "Not checked", es: "No comprobado", fr: "Non vérifié", de: "Nicht geprüft", it: "Non verificato", pt: "Não verificado",
    })) {
      for (const key of ["scamGuard.riskLabel.unknown", "safeHome.riskLabel.unknown", "health.scanWound.severityLabel.unknown"]) {
        expect(translate(language as Parameters<typeof translate>[0], key)).toBe(label);
      }
    }
  });
});
