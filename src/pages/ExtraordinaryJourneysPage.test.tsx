import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { JourneySettings, JourneyState } from "../../shared/extraordinaryJourneys/settings";
import { setLanguage } from "@/i18n";
import { VYVA_VOICE_FORCE_STOP_EVENT } from "@/lib/voiceNavigation";
import ExtraordinaryJourneysPage from "./ExtraordinaryJourneysPage";

const mocks = vi.hoisted(() => ({ apiFetch: vi.fn(), startSession: vi.fn() }));
vi.mock("@/lib/queryClient", () => ({ apiFetch: mocks.apiFetch }));
vi.mock("@elevenlabs/client", () => ({ Conversation: { startSession: mocks.startSession } }));

const config: JourneySettings = {
  mode_policy: "voice", start_channel: "app", language: "en", adventure: "surprise",
  first_journey: null, avoid_topics: [], detail_level: "light", playful_questions: true,
  schedule: { kind: "on_demand", start_date: null, end_date: null },
};

let state: JourneyState;
let microphone: ReturnType<typeof vi.fn>;
const originalMedia = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");

function renderPage(state?: object) {
  return render(<MemoryRouter initialEntries={[{ pathname: "/extraordinary-journeys", state }]}><ExtraordinaryJourneysPage /></MemoryRouter>);
}

beforeEach(() => {
  setLanguage("en");
  state = { enabled: true, settings: null, choices: [], nextDestination: null, lastResult: null };
  microphone = vi.fn(async () => ({ getTracks: () => [{ stop: vi.fn() }] }));
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: microphone } });
  mocks.startSession.mockReset();
  mocks.apiFetch.mockReset().mockImplementation(async (path: string, init?: RequestInit) => {
    if (path === "/api/extraordinary-journeys") return Response.json(state);
    if (path.endsWith("/preferences")) {
      state.settings = JSON.parse(String(init?.body));
      return Response.json({ settings: state.settings });
    }
    if (path.endsWith("/session")) return Response.json({
      signed_url: "wss://sample.invalid/signed",
      dynamic_variables: { preferred_language: "en" },
      conversation_config_override: { agent: { language: "en" } },
    });
    throw new Error("Unexpected route");
  });
});

afterEach(() => {
  if (originalMedia) Object.defineProperty(navigator, "mediaDevices", originalMedia);
  else Reflect.deleteProperty(navigator, "mediaDevices");
});

test("saves explicit wizard choices and reloads them from the signed-in profile", async () => {
  const page = renderPage();
  fireEvent.click(await screen.findByRole("button", { name: "Choose your preferences" }));
  expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Which adventure appeals to you?"), { target: { value: "surprise" } });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  fireEvent.change(screen.getByLabelText("Journey language"), { target: { value: "fr" } });
  fireEvent.change(screen.getByLabelText("End date (optional)"), { target: { value: "2099-12-01" } });
  fireEvent.click(screen.getByRole("button", { name: "Save preferences" }));
  await screen.findByRole("button", { name: "Start a journey" });
  expect(state.settings).toMatchObject({ language: "fr", schedule: { end_date: "2099-12-01" } });
  expect(mocks.startSession).not.toHaveBeenCalled();

  page.unmount();
  renderPage();
  fireEvent.click(await screen.findByRole("button", { name: "Edit preferences" }));
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  expect(screen.getByLabelText("Journey language")).toHaveValue("fr");
  expect(screen.getByLabelText("End date (optional)")).toHaveValue("2099-12-01");
});

test("only starts on tap and reloads the destination and post-call result after ending", async () => {
  state.settings = config;
  const endSession = vi.fn(async () => {});
  mocks.startSession.mockResolvedValue({ endSession });
  renderPage();
  const start = await screen.findByRole("button", { name: "Start a journey" });
  expect(mocks.startSession).not.toHaveBeenCalled();
  fireEvent.click(start);
  await screen.findByText("Journey in progress");
  expect(mocks.startSession).toHaveBeenCalledWith(expect.objectContaining({
    signedUrl: "wss://sample.invalid/signed", connectionType: "websocket",
    overrides: { agent: { language: "en" } },
  }));
  state = { ...state, nextDestination: "Venice", lastResult: { status: "completed", durationSeconds: 30 } };
  fireEvent.click(screen.getByRole("button", { name: "End journey" }));
  await screen.findByText("Venice");
  expect(screen.getByText("Completed")).toBeInTheDocument();
  expect(endSession).toHaveBeenCalledOnce();
});

test("skips the session request when microphone access is denied", async () => {
  state.settings = config;
  microphone.mockRejectedValueOnce(new Error("refused"));
  renderPage();
  fireEvent.click(await screen.findByRole("button", { name: "Start a journey" }));
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Allow microphone access"));
  expect(mocks.apiFetch.mock.calls.some(([path]) => path.endsWith("/session"))).toBe(false);
  expect(mocks.startSession).not.toHaveBeenCalled();
});

test("offers people to meet under their name in the app language", async () => {
  setLanguage("de");
  state.choices = [
    { key: "cleopatra", adventure: "people", title: "Cleopatra", labels: { de: "Kleopatra" } },
    { key: "florence", adventure: "world", title: "Florence, 1504", labels: { de: "Florenz, 1504" } },
  ];
  state.nextDestination = "Florence, 1504";
  renderPage();
  expect(await screen.findByText("Florenz, 1504")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Meine Einstellungen wählen" }));
  fireEvent.change(screen.getByLabelText("Welches Abenteuer reizt Sie?"), { target: { value: "people" } });
  fireEvent.click(screen.getByRole("button", { name: "Weiter" }));
  fireEvent.change(screen.getByLabelText("Wen möchten Sie treffen?"), { target: { value: "cleopatra" } });
  fireEvent.click(screen.getByRole("button", { name: "Weiter" }));
  expect(screen.getByText("Kleopatra")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Einstellungen speichern" }));
  await waitFor(() => expect(state.settings).toMatchObject({ adventure: "people", first_journey: "cleopatra" }));
});

test("by touch, offers the journey and the preferences without setup and waits for the button", async () => {
  mocks.startSession.mockResolvedValue({ endSession: vi.fn(async () => {}) });
  const others = vi.fn();
  window.addEventListener(VYVA_VOICE_FORCE_STOP_EVENT, others);
  renderPage();
  const start = await screen.findByRole("button", { name: "Start a journey" });
  expect(screen.getByRole("button", { name: "Choose your preferences" })).toBeInTheDocument();
  expect(microphone).not.toHaveBeenCalled();
  fireEvent.click(start);
  await screen.findByText("Journey in progress");
  expect(others).toHaveBeenCalledOnce();
  expect(mocks.apiFetch.mock.calls.some(([path]) => path.endsWith("/preferences"))).toBe(false);
  window.removeEventListener(VYVA_VOICE_FORCE_STOP_EVENT, others);
});

test("by voice, starts once on arrival and gives way when another voice starts", async () => {
  const endSession = vi.fn(async () => {});
  mocks.startSession.mockResolvedValue({ endSession });
  renderPage({ voiceActionId: "voice_journeys_start" });
  await screen.findByText("Journey in progress");
  act(() => void window.dispatchEvent(new CustomEvent(VYVA_VOICE_FORCE_STOP_EVENT, { detail: { requester: "companion" } })));
  await screen.findByRole("button", { name: "Start a journey" });
  expect(endSession).toHaveBeenCalledOnce();
  expect(mocks.startSession).toHaveBeenCalledOnce();
});
