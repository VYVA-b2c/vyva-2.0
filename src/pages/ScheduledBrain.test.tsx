import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ScheduledBrain from "./ScheduledBrain";

vi.mock("@/i18n", () => ({ setLanguage: vi.fn() }));
vi.mock("@/games/shared/BrainCoachProgramRunner", () => ({
  WIRED: { sequence_memory: ({ onEngineTrace }: { onEngineTrace: (raw: unknown) => void }) =>
    <button type="button" onClick={() => onEngineTrace({ taps: ["fixture"] })}>Submit exercise</button> },
}));

const fetchMock = vi.fn();
const activity = { activity: "sequence_memory", level: 2, spoken: false };
const step = { activity_key: activity.activity };

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function startSession(steps = [step]) {
  fetchMock
    .mockResolvedValueOnce(Response.json({ language: "en", date: "2027-03-24T11:00:00Z",
      estimatedMinutes: 3, activities: [activity] }))
    .mockResolvedValueOnce(Response.json({ language: "en", playToken: "fixture-play", session: "fixture", steps }));
  render(<ScheduledBrain ticket="fixture-ticket" />);
  fireEvent.click(await screen.findByRole("button", { name: "Start session" }));
}

describe("Scheduled Brain Coach result saving", () => {
  it("advances past an unscored result and shows it in the recap", async () => {
    await startSession([step, { ...step }]);
    const unscored = { activity: activity.activity, level: activity.level, status: "unscored" };
    fetchMock.mockResolvedValueOnce(Response.json({ marks: [unscored] }));
    const first = await screen.findByRole("button", { name: "Submit exercise" });
    fireEvent.click(first);
    await waitFor(() => expect(first).not.toBeInTheDocument());
    fetchMock.mockResolvedValueOnce(Response.json({ marks: [unscored, { ...unscored, status: "scored", correct: 75, possible: 100 }] }));
    fireEvent.click(screen.getByRole("button", { name: "Submit exercise" }));
    expect(await screen.findByText("Not scored")).toBeInTheDocument();
    expect(screen.getByText("75%")).toBeInTheDocument();
    expect(JSON.parse(fetchMock.mock.calls[3][1].body).index).toBe(1);
  });

  it("ends with an expiry message and no retry when saving returns 410", async () => {
    await startSession();
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 410 }));
    fireEvent.click(await screen.findByRole("button", { name: "Submit exercise" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("This session has expired.");
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
    expect(screen.queryByText("Your session has been saved.")).not.toBeInTheDocument();
  });

  it("resends the original trace and lets the user finish after another failure", async () => {
    await startSession();
    fetchMock.mockImplementation(async () => new Response(null, { status: 503 }));
    fireEvent.click(await screen.findByRole("button", { name: "Submit exercise" }));
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    fireEvent.click(await screen.findByRole("button", { name: "Finish without saving" }));
    expect(fetchMock.mock.calls[2][1].body).toBe(fetchMock.mock.calls[3][1].body);
    expect(await screen.findByRole("alert")).toHaveTextContent("We could not confirm that your latest result was saved.");
    expect(screen.getByText("No scores were confirmed as saved.")).toBeInTheDocument();
    expect(screen.queryByText("Your session has been saved.")).not.toBeInTheDocument();
  });
});
