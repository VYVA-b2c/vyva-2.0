import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiFetch } from "@/lib/queryClient";
import ScheduledSupportSettings from "./ScheduledSupportSettings";

vi.mock("@/i18n", () => ({ useLanguage: () => ({ language: "en" }) }));
vi.mock("@/lib/queryClient", () => ({ apiFetch: vi.fn() }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/components/CanonicalDetailFlowShell", () => ({
  CanonicalVoiceButton: () => null,
  CanonicalDetailFlowShell: ({ children, onBack, shellContract }: {
    children: React.ReactNode; onBack: () => void; shellContract: { headerTitle: string };
  }) => <main><button onClick={onBack}>Back</button><h1>{shellContract.headerTitle}</h1>{children}</main>,
}));

const reminder = {
  id: "one", friendly_label: "Morning call", interaction_type: "CHECK_IN",
  status: "ACTIVE", frequency_type: "DAILY", times_of_day: ["09:00"], days_of_week: [],
  timezone: "Europe/Madrid", preferred_language: "en", quiet_hours_start: "21:00", quiet_hours_end: "08:00",
  next_run_at: "2099-01-03T08:00:00Z", admin_edit_allowed: false,
  escalation_contacts: [{ name: "Sam", contact: "123" }, { name: "Alex", contact: "456" }],
};

function setup(schedules: unknown[], events: unknown[] = [], logs: unknown[] = []) {
  const client = new QueryClient({ defaultOptions: { queries: {
    retry: false,
    queryFn: async ({ queryKey }) => {
      if (queryKey[0] === "/api/users/me/schedules") return { schedules };
      if (queryKey[0] === "/api/profile/scheduled-events") return { events };
      return { logs };
    },
  } } });
  render(<QueryClientProvider client={client}><MemoryRouter><ScheduledSupportSettings /></MemoryRouter></QueryClientProvider>);
}

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

describe("My Reminders", () => {
  beforeEach(() => {
    vi.mocked(apiFetch).mockReset().mockImplementation(async () => new Response("{}"));
  });

  it("only highlights the next active reminder and keeps paused reminders accessible", async () => {
    setup([
      { ...reminder, id: "p", friendly_label: "Brain Coach", is_paused: true },
      { ...reminder, id: "x", friendly_label: "Old reminder", status: "CANCELLED" },
      { ...reminder, id: "past", friendly_label: "Previous call", next_run_at: "2020-01-01T10:00:00Z" },
      reminder,
    ]);
    expect(await screen.findByRole("button", { name: /Next reminder.*Morning call/ })).toBeVisible();
    expect(screen.queryByText("Old reminder")).toBeNull();
    click(/Brain Coach/);
    click("Resume reminder");
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/api/schedules/p/resume", expect.objectContaining({ method: "POST" })));
  });

  it("keeps events separate, drops cancelled and duplicate medication rows and reveals event details", async () => {
    const event = { id: "a", status: "upcoming", title: "Clinic", scheduled_for: "2099-01-03T10:00:00Z", description: "Follow-up" };
    setup([], [event, { ...event, id: "b", status: "cancelled", title: "Cancelled" },
      { ...event, id: "medication:m:1", title: "Duplicate" }]);
    expect(await screen.findByText("No reminders yet")).toBeVisible();
    click(/Upcoming events/);
    expect(screen.queryByText(/Cancelled|Duplicate/)).toBeNull();
    fireEvent.click(screen.getByText("Clinic"));
    expect(screen.getByText("Follow-up")).toBeVisible();
  });

  it("keeps active recurring events after their first date without showing that date as upcoming", async () => {
    const past = { scheduled_for: "2020-01-03T10:00:00Z", status: "upcoming", source: "admin", channel: "app" };
    setup([], [
      ...["daily", "weekly", "monthly"].map(recurrence => ({ ...past, id: recurrence, title: recurrence, recurrence })),
      { ...past, id: "x", title: "Past one-off", recurrence: "none" },
      { ...past, id: "y", title: "Cancelled series", recurrence: "daily", status: "cancelled" },
      { ...past, id: "z", title: "Completed series", recurrence: "monthly", status: "completed" },
    ]);
    await screen.findByText("No reminders yet");
    click(/Upcoming events/);
    for (const interval of ["daily", "weekly", "monthly"]) {
      expect(screen.getByText(`Repeats ${interval}`)).toBeVisible();
    }
    expect(screen.queryByText(/Past one-off|Cancelled series|Completed series/)).toBeNull();
    fireEvent.click(screen.getByText("weekly"));
    expect(screen.getAllByText("First event").filter(el => el.closest("details")?.open)).toHaveLength(1);
  });

  it("keeps the correct activity for reminders of the same kind and discards cancelled edits", async () => {
    setup([reminder], [], [
      { id: "1", scheduled_interaction_id: "other", interaction_type: "CHECK_IN", outcome: "MISSED" },
      { id: "2", scheduled_interaction_id: "one", interaction_type: "CHECK_IN", outcome: "COMPLETED" },
    ]);
    fireEvent.click(await screen.findByText("Morning call"));
    expect(await screen.findByText("Completed")).toBeVisible();
    click("Edit reminder");
    fireEvent.change(screen.getByLabelText("Time 1"), { target: { value: "11:30" } });
    click("Cancel");
    click("Edit reminder");
    expect(screen.getByLabelText("Time 1")).toHaveValue("09:00");
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("validates days and times, keeps extra contacts and saves only when requested", async () => {
    setup([reminder]);
    fireEvent.click(await screen.findByText("Morning call"));
    click("Edit reminder");
    fireEvent.change(screen.getByLabelText("Repeat"), { target: { value: "WEEKLY" } });
    click("Save reminder");
    expect(screen.getByRole("alert")).toHaveTextContent("Choose at least one day");
    click("Mon");
    click("Add another time");
    click("Save reminder");
    expect(screen.getByRole("alert")).toHaveTextContent("Choose a time");
    fireEvent.change(screen.getByLabelText("Time 2"), { target: { value: "12:30" } });
    click("More options");
    fireEvent.click(screen.getByText("Contact for help"));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Lee" } });
    click("Done");
    expect(apiFetch).not.toHaveBeenCalled();
    click("Save reminder");
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(1));
    const [url, init] = vi.mocked(apiFetch).mock.calls[0];
    expect(url).toBe("/api/schedules/one");
    const payload = JSON.parse(String(init?.body));
    expect(payload).toMatchObject({
      days_of_week: ["MON"], times_of_day: ["09:00", "12:30"],
      escalation_contacts: [{ name: "Lee", contact: "123" }, { name: "Alex", contact: "456" }],
    });
    expect(payload).not.toHaveProperty("admin_edit_allowed");
  });

  it("uses readable English for built-in schedules without replacing a named reminder", async () => {
    setup([{ ...reminder, friendly_label: "Llamadas de seguimiento" }, { ...reminder, id: "two", friendly_label: "Call Sofia" }]);
    expect(await screen.findByText("Check-in call")).toBeVisible();
    expect(screen.getByText("Call Sofia")).toBeVisible();
  });

  it("shows mixed caregiver permissions before an explicit change", async () => {
    setup([reminder, { ...reminder, id: "two", admin_edit_allowed: true }]);
    await screen.findByText("Some");
    click(/Caregiver help/);
    expect(screen.getByText("1 of 2 reminders")).toBeVisible();
    expect(apiFetch).not.toHaveBeenCalled();
    click("Turn off access for all");
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(2));
    for (const [, init] of vi.mocked(apiFetch).mock.calls) {
      expect(JSON.parse(String(init?.body))).toEqual({ admin_edit_allowed: false });
    }
  });
});
