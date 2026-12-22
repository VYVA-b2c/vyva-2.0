import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CoachConversation } from "./CoachConversation";

const mock = vi.hoisted(() => ({ start: vi.fn(), stop: vi.fn(), memory: vi.fn(), api: vi.fn() }));
vi.mock("@/i18n", () => ({ useLanguage: () => ({language: "fr"}) }));
vi.mock("@/lib/queryClient", () => ({ apiFetch: mock.api }));
vi.mock("@/lib/sharedMemory", () => ({ memoryAction: mock.memory, memoryVoice: vi.fn() }));
vi.mock("@elevenlabs/client", () => ({ Conversation: { startSession: mock.start } }));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it("passes only private preferences into a signed Concierge call, captures eligible replies and disconnects on consent changes", async () => {
  const fact = { source: "garden", text: "I love growing roses.", created: "private metadata" };
  mock.start.mockResolvedValue({ endSession: mock.stop });
  mock.stop.mockResolvedValue(undefined);
  mock.memory.mockImplementation(async ({op}) => op === "context"
    ? { enabled: true, profile: "p", revision: 3, facts: [fact] }
    : op === "capture" ? {accepted:true,revision:4}
    : { status: "on", revision: 3, profile: "p" });
  mock.api.mockResolvedValue(Response.json({signed_url:"wss://example.test",agent_slug:"private-b2b-concierge"}));
  render(<CoachConversation profile="p" />);
  fireEvent.click(screen.getByRole("button", {name:"Concierge"}));
  await screen.findByText(/Microphone on/);
  const options = mock.start.mock.calls[0][0];
  expect(mock.api.mock.calls[0][1].headers).toEqual({"x-vyva-memory-profile":"p"});
  expect(JSON.parse(mock.api.mock.calls[0][1].body)).toEqual({agent_slug:"private-b2b-concierge",revision:3});
  expect(options.overrides.agent.language).toBe("fr");
  expect(JSON.parse(options.dynamicVariables.programme_context)).toEqual({
    moduleKey:"concierge", mode:"private_planning", language:"fr",
    preferences:[{source:"garden",preference:fact.text}],
  });
  options.onMessage({source:"ai",message:"I enjoy playing piano."});
  options.onMessage({source:"user",message:"I want a taxi tomorrow."});
  options.onMessage({source:"user",message:"I enjoy listening to jazz."});
  await waitFor(() => expect(mock.memory).toHaveBeenCalledWith(
    {op:"capture",agent:"concierge",revision:3,text:"I enjoy listening to jazz."},"p"));
  expect(mock.memory.mock.calls.filter(([cmd])=>cmd.op==="capture")).toHaveLength(1);
  act(() => {window.dispatchEvent(new Event("vyva-memory-changed"));});
  expect(mock.stop).toHaveBeenCalledTimes(1);
});

it("refuses a stale profile before requesting a voice connection", async () => {
  mock.memory.mockResolvedValue({enabled:true,profile:"someone-else",revision:1,facts:[]});
  render(<CoachConversation profile="p" />);
  fireEvent.click(screen.getByRole("button",{name:"Concierge"}));
  await screen.findByText(/Unable to start/);
  expect(mock.api).not.toHaveBeenCalled();
  expect(mock.start).not.toHaveBeenCalled();
});
