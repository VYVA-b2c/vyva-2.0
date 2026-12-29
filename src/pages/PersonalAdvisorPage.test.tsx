import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PersonalAdvisorLink } from "@/components/PersonalAdvisorLink";
import { PERSONAL_ADVISOR_COPY } from "@/lib/personalAdvisorCopy";
import { compareAdvisorCosts, defaultAdvisorSettings } from "../../shared/personalAdvisor";
import PersonalAdvisorPage from "./PersonalAdvisorPage";

const mock = vi.hoisted(() => ({ api: vi.fn(), start: vi.fn(), end: vi.fn(), language: "en" }));
vi.mock("@/i18n", async (original) => ({ ...await original<typeof import("@/i18n")>(), useLanguage: () => ({ language: mock.language, t: (key: string) => key }) }));
vi.mock("@/lib/queryClient", () => ({ apiFetch: mock.api }));
vi.mock("@elevenlabs/client", () => ({ Conversation: { startSession: mock.start } }));

const copy = PERSONAL_ADVISOR_COPY.en;
const calculation = compareAdvisorCosts({ horizon_months: 24, options: [
  { label: "Low start", one_off_cents: 0, regular_cents: 4000, period: "month", intro_cents: 1500, intro_months: 6 },
  { label: "Steady", one_off_cents: 0, regular_cents: 3500, period: "month" },
] });
const overview = { enabled: true, canStart: true, settings: defaultAdvisorSettings("en"), comparisons: [
  { id: "c1", title: "Phone plans", category: "subscription_or_service", createdAt: "2026-12-26T10:00:00Z", content: { calculation, priorities: [], questions: ["Is there a penalty?"] } },
] };
const session = { session_id: "s1", signed_url: "wss://synthetic.invalid", dynamic_variables: { country: "none" }, conversation_config_override: { agent: { language: "en" } } };
let data: object = overview;
const calls = (method: string) => mock.api.mock.calls.filter(([, init]) => init?.method === method);
function open(node = <PersonalAdvisorPage />) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, queryFn: async () => data } } });
  return render(<QueryClientProvider client={client}><MemoryRouter>{node}</MemoryRouter></QueryClientProvider>);
}

beforeEach(() => {
  data = overview;
  mock.language = "en";
  mock.end.mockResolvedValue(undefined);
  mock.start.mockResolvedValue({ endSession: mock.end });
  mock.api.mockImplementation(async (url: string) => url.endsWith("/session") ? Response.json(session) : url.endsWith("/document") ? Response.json({ status: "read" }) : new Response(null, { status: 204 }));
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: vi.fn(async () => ({ getTracks: () => [{ stop: vi.fn() }] })) } });
});
afterEach(() => { cleanup(); vi.resetAllMocks(); });

it("starts a conversation, adds a letter and ends the session once", async () => {
  open();
  fireEvent.change(await screen.findByLabelText(new RegExp(copy.request.slice(0, 20))), { target: { value: "Compare phone plans" } });
  fireEvent.click(screen.getByRole("button", { name: copy.start }));
  await screen.findByText(copy.listening);
  expect(JSON.parse(mock.api.mock.calls[0][1].body)).toEqual({ request: "Compare phone plans" });
  expect(mock.start).toHaveBeenCalledWith(expect.objectContaining({ signedUrl: session.signed_url, dynamicVariables: session.dynamic_variables, overrides: session.conversation_config_override }));
  fireEvent.change(await screen.findByTestId("advisor-letter"), { target: { files: [new File(["x"], "bill.png", { type: "image/png" })] } });
  await screen.findByText(copy.letterRead);
  fireEvent.click(screen.getByRole("button", { name: copy.stop }));
  mock.start.mock.calls[0][0].onDisconnect();
  await waitFor(() => expect(mock.api.mock.calls.filter(([url]) => url === "/api/advisor/session/s1/end")).toHaveLength(1));
  expect(mock.end).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button", { name: copy.start })).toBeInTheDocument();
});

it("does not use up a conversation without a microphone or with an account number", async () => {
  open();
  const field = await screen.findByLabelText(new RegExp(copy.request.slice(0, 20)));
  fireEvent.change(field, { target: { value: "Call 600 123 456" } });
  fireEvent.click(screen.getByRole("button", { name: copy.start }));
  await screen.findByText(copy.personalNumber);
  fireEvent.change(field, { target: { value: "" } });
  vi.mocked(navigator.mediaDevices.getUserMedia).mockRejectedValue(new Error("denied"));
  fireEvent.click(screen.getByRole("button", { name: copy.start }));
  await screen.findByText(copy.microphone);
  expect(mock.api).not.toHaveBeenCalled();
});

it("ends the session when the page closes or the voice service fails", async () => {
  const view = open();
  fireEvent.click(await screen.findByRole("button", { name: copy.start }));
  await screen.findByText(copy.listening);
  view.unmount();
  expect(mock.end).toHaveBeenCalledTimes(1);
  expect(mock.api).toHaveBeenLastCalledWith("/api/advisor/session/s1/end", expect.objectContaining({ keepalive: true }));
  mock.start.mockRejectedValue(new Error("down"));
  open();
  fireEvent.click(await screen.findByRole("button", { name: copy.start }));
  await screen.findByText(copy.startFailed);
  expect(mock.api.mock.calls.filter(([url]) => String(url).endsWith("/end"))).toHaveLength(2);
});

it("remembers preferences only after agreement and forgets them when it is withdrawn", async () => {
  open();
  const remember = await screen.findByLabelText(copy.remember);
  expect(screen.queryByLabelText(copy.budget)).toBeNull();
  fireEvent.click(remember);
  fireEvent.change(screen.getByLabelText(copy.budget), { target: { value: "50 €" } });
  fireEvent.click(screen.getByRole("button", { name: copy.priorityNames.price }));
  fireEvent.click(screen.getByRole("button", { name: copy.save }));
  await screen.findByText(copy.saved);
  expect(JSON.parse(calls("PUT")[0][1].body)).toEqual({ ...defaultAdvisorSettings("en"), remember: true, budget: "50 €", priorities: ["price"] });
  fireEvent.click(remember);
  fireEvent.click(screen.getByRole("button", { name: copy.save }));
  await screen.findByText(copy.saved);
  expect(JSON.parse(calls("PUT")[1][1].body)).toEqual(defaultAdvisorSettings("en"));
});

it("explains why settings were not saved", async () => {
  open();
  for (const name of Object.values(copy.topicNames)) fireEvent.click(await screen.findByRole("button", { name }));
  fireEvent.click(screen.getByRole("button", { name: copy.save }));
  expect(await screen.findByRole("alert")).toHaveTextContent(copy.chooseTopic);
  fireEvent.click(screen.getByRole("button", { name: copy.topicNames.bills }));
  mock.api.mockResolvedValue(Response.json({ code: "person_must_agree" }, { status: 403 }));
  fireEvent.click(screen.getByRole("button", { name: copy.save }));
  await screen.findByText(copy.mustAgree);
});

it("shows the later price of a saved comparison and deletes it", async () => {
  open();
  await screen.findByText("€810.00");
  expect(screen.getByText(copy.afterIntro("€40.00"))).toBeInTheDocument();
  mock.api.mockResolvedValueOnce(new Response(null, { status: 500 }));
  fireEvent.click(screen.getByRole("button", { name: /Phone plans/ }));
  await screen.findByText(copy.removeFailed);
  fireEvent.click(screen.getByRole("button", { name: /Phone plans/ }));
  await screen.findByText(copy.noComparisons);
});

it("offers settings but no conversation until it is ready, and nothing while it is off", async () => {
  data = { ...overview, canStart: false };
  open();
  await screen.findByText(copy.notReady);
  expect(screen.queryByRole("button", { name: copy.start })).toBeNull();
  expect(screen.getByRole("button", { name: copy.save })).toBeInTheDocument();
  cleanup();
  data = { enabled: false };
  open(<><PersonalAdvisorPage /><PersonalAdvisorLink /></>);
  await screen.findByText(copy.off);
  expect(screen.queryByTestId("link-personal-advisor")).toBeNull();
});

it("has complete copy in every language and falls back to English in Italian", async () => {
  const flat = (value: object): string[] => Object.values(value).flatMap((item) => typeof item === "string" ? [item] : typeof item === "function" ? [item("9")] : flat(item));
  for (const [code, translated] of Object.entries(PERSONAL_ADVISOR_COPY)) {
    expect(flat(translated)).toHaveLength(flat(copy).length);
    if (code !== "en") expect(flat(translated).filter((text) => flat(copy).includes(text))).toEqual([]);
  }
  mock.language = "it";
  open(<PersonalAdvisorLink />);
  expect(await screen.findByTestId("link-personal-advisor")).toHaveTextContent(copy.title);
});
