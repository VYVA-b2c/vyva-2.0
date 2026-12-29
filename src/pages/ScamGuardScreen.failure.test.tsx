import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ScamGuardScreen from "./ScamGuardScreen";

const { apiFetchMock, speakTextMock, stopTtsMock } = vi.hoisted(() => ({
  apiFetchMock: vi.fn(),
  speakTextMock: vi.fn(),
  stopTtsMock: vi.fn(),
}));

vi.mock("@/lib/queryClient", () => ({
  apiFetch: apiFetchMock,
  queryClient: { invalidateQueries: vi.fn() },
}));
vi.mock("@/hooks/useVyvaVoice", () => ({
  useVyvaVoice: () => ({ startVoice: vi.fn(), stopVoice: vi.fn(), status: "disconnected", isConnecting: false }),
  useTtsReadout: () => ({ speakText: speakTextMock, stopTts: stopTtsMock, isTtsSpeaking: false }),
}));
vi.mock("@/hooks/useVoiceActionFulfillment", () => ({
  useVoiceActionFulfillment: () => ({
    action: null,
    isActiveActionAccepted: false,
    acceptActiveAction: vi.fn(),
    completeActiveAction: vi.fn(),
    payloadValue: () => "",
  }),
}));
vi.mock("@/contexts/ProfileContext", () => ({ useProfile: () => ({ profile: null }) }));
vi.mock("@/lib/showVyvaEvidence", () => ({
  prepareShowVyvaEvidenceFile: vi.fn(async () => ({
    dataUrl: "data:image/png;base64,AAAA", fileName: "letter.png", mimeType: "image/png", kind: "image",
  })),
  reviewShowVyvaVisualEvidence: vi.fn(),
}));
// The capture preview is covered elsewhere; here it only submits the item.
vi.mock("@/components/ShowVyvaCaptureCoach", () => ({
  default: ({ evidence, onUse }: { evidence: unknown; onUse: (evidence: unknown) => void }) => (
    <button data-testid="submit-capture" onClick={() => onUse(evidence)} />
  ),
}));

async function submitLetter() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, queryFn: async () => [] } } });
  const { container } = render(
    <QueryClientProvider client={client}><MemoryRouter><ScamGuardScreen /></MemoryRouter></QueryClientProvider>,
  );
  fireEvent.change(container.querySelector('input[type="file"]')!, {
    target: { files: [new File(["x"], "letter.png", { type: "image/png" })] },
  });
  fireEvent.click(await screen.findByTestId("submit-capture"));
  await waitFor(() => expect(speakTextMock).toHaveBeenCalled());
  return speakTextMock.mock.calls[0][0] as string;
}

function respond(body: unknown, ok = true) {
  apiFetchMock.mockResolvedValue({ ok, status: ok ? 200 : 500, json: async () => body });
}

describe("Scam Guard when a check fails", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    ["the request fails", () => apiFetchMock.mockRejectedValue(new Error("offline"))],
    ["the server errors", () => respond({}, false)],
    ["the server reports a failed analysis", () => respond({ riskLevel: "Safe", resultTitle: "x", explanation: "x", steps: [], isFallback: true })],
    ["the level is unrecognised", () => respond({ riskLevel: "???", resultTitle: "Title", explanation: "x", steps: [] })],
  ])("neither says nor shows Safe when %s", async (_name, arrange) => {
    arrange();
    const spoken = await submitLetter();
    expect(spoken).toMatch(/^Not checked\./);
    expect(spoken).not.toMatch(/\bsafe\b/i);
    expect(screen.getByTestId("section-scam-result")).toHaveTextContent("Not enough information");
  });

  it("still announces a genuine Safe result", async () => {
    respond({ riskLevel: "Safe", resultTitle: "Looks legitimate", explanation: "Known sender.", steps: [] });
    expect(await submitLetter()).toMatch(/^Safe\./);
  });
});
