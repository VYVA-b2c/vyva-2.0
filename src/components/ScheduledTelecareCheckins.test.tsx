import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ScheduledTelecareCheckins } from "./ScheduledTelecareCheckins";
import { apiFetch } from "@/lib/queryClient";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "synthetic-user" } }) }));
vi.mock("@/lib/queryClient", () => ({ apiFetch: vi.fn() }));
const api = vi.mocked(apiFetch);
afterEach(() => { cleanup(); vi.resetAllMocks(); });
function open(syntheticRehearsal = false) {
  const query = vi.fn().mockResolvedValueOnce({ prompts: [{ id: "app_ab", expiresAt: "2099-01-01" }], syntheticRehearsal })
    .mockResolvedValue({ prompts: [], syntheticRehearsal });
  const client = new QueryClient({ defaultOptions: { queries: { queryFn: query, retry: false } } });
  render(<QueryClientProvider client={client}><ScheduledTelecareCheckins /></QueryClientProvider>);
  return { client, query };
}
it("shows a scheduled check-in and refreshes after acknowledging it", async () => {
  api.mockResolvedValue(Response.json({ recorded: true }));
  const { query } = open();
  fireEvent.click(await screen.findByRole("button", { name: "Reply to check-in" }));
  expect(await screen.findByRole("status")).toHaveTextContent("reply was recorded");
  expect(api).toHaveBeenCalledWith("/api/health/scheduled-checkins", { method: "POST", body: JSON.stringify({ promptId: "app_ab" }) });
  await waitFor(() => expect(query).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(screen.queryByRole("button")).not.toBeInTheDocument());
});
it("explains when a prompt has expired instead of claiming success", async () => {
  api.mockResolvedValue(Response.json({ recorded: false }));
  open();
  fireEvent.click(await screen.findByRole("button"));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("no longer open"));
});
it("keeps a failed acknowledgement available to retry", async () => {
  api.mockResolvedValue(Response.json({ error: "unavailable" }, { status: 503 }));
  open();
  fireEvent.click(await screen.findByRole("button"));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Try again"));
  expect(screen.getByRole("button")).toBeEnabled();
});
it("keys the query to the signed-in person", async () => {
  const { client } = open();
  await screen.findByRole("button");
  expect(client.getQueryData(["/api/health/scheduled-checkins", "synthetic-user"])).toBeDefined();
  expect(client.getQueryData(["/api/health/scheduled-checkins", "another-user"])).toBeUndefined();
});
it("keeps the production synthetic qualification visible after a successful acknowledgement", async () => {
  api.mockResolvedValue(Response.json({ recorded: true }));
  open(true);
  fireEvent.click(await screen.findByRole("button", { name: "Reply to check-in" }));
  await waitFor(() => expect(screen.queryByRole("button")).not.toBeInTheDocument());
  expect(screen.getByText(/Synthetic App-only rehearsal/)).toHaveTextContent("does not establish real patient contact");
});
