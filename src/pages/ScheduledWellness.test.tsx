import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import ScheduledWellness from "./ScheduledWellness";

afterEach(() => {
  vi.unstubAllGlobals();
  history.replaceState(null, "", "/");
});

it.each([
  ["en", "Your activities", "Chair yoga"],
  ["fr", "Vos activités", "Yoga sur chaise"],
  ["es", "Tus actividades", "Yoga en silla"],
  ["de", "Ihre Aktivitäten", "Stuhl-Yoga"],
  ["pt", "As suas atividades", "Ioga na cadeira"],
])("shows the opened session’s eligible activity names in %s", async (language, heading, title) => {
  const ticket = "acad52" + "0".repeat(58);
  history.replaceState(null, "", "/wellness/scheduled#" + ticket);
  const claim = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      language,
      exercises: ["chair-yoga", "heel-raises", "unknown"],
      position: "seated",
      pace: "gentle",
      firstName: "SamplePerson",
    }),
  });
  vi.stubGlobal("fetch", claim);

  render(<ScheduledWellness />);
  expect(screen.queryByText(title)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /open session/i }));

  const activities = await screen.findByRole("region", { name: heading });
  expect(within(activities).getAllByRole("listitem")).toHaveLength(1);
  expect(within(activities).getByText(title)).toBeInTheDocument();
  expect(screen.queryByText("SamplePerson")).not.toBeInTheDocument();
  expect(claim).toHaveBeenCalledOnce();
  expect(claim).toHaveBeenCalledWith(
    "/api/public/wellness/session",
    expect.objectContaining({ body: JSON.stringify({ ticket }) }),
  );
});
