import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { JourneySettings, JourneyState } from "../../shared/extraordinaryJourneys/settings";
import { setLanguage } from "@/i18n";
import { VYVA_VOICE_FORCE_STOP_EVENT } from "@/lib/voiceNavigation";
import { existsSync } from "node:fs";
import catalogue from "../../shared/extraordinaryJourneys/catalogue.json";
import pictureFocus from "./extraordinaryJourneys/pictureFocus.json";
import { journeyNote } from "./extraordinaryJourneys/journeyNotes";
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
  fireEvent.click(screen.getByRole("button", { name: /VYVA/ }));
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  fireEvent.click(screen.getByRole("button", { name: "Edit: Journey language" }));
  fireEvent.click(screen.getByRole("button", { name: "Français" }));
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  fireEvent.click(screen.getByRole("button", { name: "Edit: Dates" }));
  fireEvent.change(screen.getByLabelText("End date (optional)"), { target: { value: "2099-12-01" } });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  fireEvent.click(screen.getByRole("button", { name: "Save preferences" }));
  await screen.findByRole("button", { name: "Start a journey" });
  expect(state.settings).toMatchObject({ language: "fr", schedule: { end_date: "2099-12-01" } });
  expect(mocks.startSession).not.toHaveBeenCalled();

  page.unmount();
  renderPage();
  fireEvent.click(await screen.findByRole("button", { name: "Edit preferences" }));
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  expect(screen.getByText("Français")).toBeInTheDocument();
  expect(within(document.querySelector<HTMLElement>("form dl")!).getByText("until 1 December 2099")).toBeInTheDocument();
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
  fireEvent.click(within(screen.getByRole("group", { name: "Welches Abenteuer reizt Sie?" })).getAllByRole("button")[0]);
  fireEvent.click(screen.getByRole("button", { name: "Weiter" }));
  fireEvent.click(within(screen.getByRole("group", { name: "Wen möchten Sie treffen?" })).getByRole("button", { name: /Kleopatra/ }));
  fireEvent.click(screen.getByRole("button", { name: "Weiter" }));
  expect(screen.getAllByText("Kleopatra")).toHaveLength(2);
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

test("reaches every journey in the catalogue, each with its picture, note and credit", async () => {
  const entries = catalogue.filter((entry) => !("hidden" in entry && entry.hidden))
    .map(({ key, adventure, title }) => ({ key, adventure, title }));
  state.choices = entries;
  renderPage();
  fireEvent.click(await screen.findByRole("button", { name: "Choose your preferences" }));
  const seen = new Set<string>();
  for (const index of [0, 1, 2, 3]) {
    const group = screen.getByRole("group", { name: "Which adventure appeals to you?" });
    fireEvent.click(within(group).getAllByRole("button")[index]);
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    for (const tab of within(screen.getByRole("group", { name: "Themes" })).getAllByRole("button")) {
      fireEvent.click(tab);
      for (const image of document.querySelectorAll<HTMLImageElement>("form button img")) {
        seen.add(image.getAttribute("src")!.replace("/assets/journeys/", "").replace(".webp", ""));
      }
    }
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
  }
  expect([...seen].sort()).toEqual(entries.map(({ key }) => key).sort());
  for (const { key } of entries) {
    expect(existsSync(`public/assets/journeys/${key}.webp`), key).toBe(true);
    for (const code of ["en", "fr", "es", "de", "pt", "it"] as const) expect(journeyNote(key, code), key).not.toBe("");
  }
});

test("saves topics, style and dates, and refuses an end date before the start", async () => {
  state.settings = config;
  renderPage();
  fireEvent.click(await screen.findByRole("button", { name: "Edit preferences" }));
  const next = () => fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  next();
  fireEvent.click(screen.getByRole("button", { name: /^Edit: .*avoid/i }));
  fireEvent.click(screen.getByRole("button", { name: "War" }));
  next();
  fireEvent.click(screen.getByRole("button", { name: /^Edit: .*(style|stor)/i }));
  fireEvent.click(screen.getByRole("button", { name: "No" }));
  next();
  fireEvent.click(screen.getByRole("button", { name: "Edit: Dates" }));
  fireEvent.change(screen.getByLabelText(/^Start date/), { target: { value: "2099-12-02" } });
  fireEvent.change(screen.getByLabelText(/^End date/), { target: { value: "2099-12-01" } });
  next();
  expect(screen.getByRole("alert")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText(/^End date/), { target: { value: "2099-12-03" } });
  next();
  fireEvent.click(screen.getByRole("button", { name: "Save preferences" }));
  await waitFor(() => expect(state.settings).toMatchObject({
    avoid_topics: ["war"], playful_questions: false, schedule: { start_date: "2099-12-02", end_date: "2099-12-03" },
  }));
});

test("keeps the phone summary short: the list of choices opens and closes with one button", async () => {
  state.settings = config;
  renderPage();
  fireEvent.click(await screen.findByRole("button", { name: "Edit preferences" }));
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  const toggle = screen.getByRole("button", { name: "Change my choices" });
  const list = document.querySelector("form dl")!;
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(list).toHaveClass("max-sm:hidden");
  fireEvent.click(toggle);
  expect(screen.getByRole("button", { name: "Hide my choices" })).toHaveAttribute("aria-expanded", "true");
  expect(list).not.toHaveClass("max-sm:hidden");
  fireEvent.click(screen.getByRole("button", { name: "Edit: Dates" }));
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  expect(screen.getByRole("button", { name: "Hide my choices" })).toBeInTheDocument();
});

test("shows the detail of a destination on phones only once it is chosen, and frames every adjusted picture", async () => {
  state.choices = catalogue.filter((entry) => !("hidden" in entry && entry.hidden)).map(({ key, adventure, title }) => ({ key, adventure, title }));
  renderPage();
  fireEvent.click(await screen.findByRole("button", { name: "Choose your preferences" }));
  fireEvent.click(within(screen.getByRole("group", { name: "Which adventure appeals to you?" })).getAllByRole("button")[2]);
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  const note = () => screen.getByText(journeyNote("florence", "en"));
  expect(note()).toHaveClass("max-sm:hidden");
  fireEvent.click(screen.getByRole("button", { name: /^Florence/ }));
  expect(note()).not.toHaveClass("max-sm:hidden");
  for (const [key, point] of Object.entries(pictureFocus)) {
    expect(catalogue.some((entry) => entry.key === key), key).toBe(true);
    expect(point >= 0 && point <= 100, key).toBe(true);
  }
});
