/** @vitest-environment-options {"url":"https://v2.vyva.life/admin"} */
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { apiFetch } from "@/lib/queryClient";
import WorkspaceDirectory from "./WorkspaceDirectory";
import { handoffs, mockCustomers } from "../../../shared/consoleHandoff.fixtures";
import { solutions } from "./workspaceAdmin";

vi.mock("@/lib/queryClient", () => ({ apiFetch: vi.fn() }));
const code = "X".repeat(43);
const data = {
  vertical: "home_care", total: 1, pages: 1, counts: { setup: 1, pilot: 0, live: 0 },
  rows: [{ id: "ws_2", name: "North", mode: "setup", status: "active", kind: "customer",
    accountName: "City", accountId: "account_1", accountStatus: "active", readiness: null }],
};
function open(vertical = data.vertical) {
  const tab = { opener: {}, document: { title: "", body: { textContent: "" } }, location: { replace: vi.fn() } };
  vi.stubGlobal("open", () => tab);
  render(<MemoryRouter><WorkspaceDirectory solution={solutions.find(item => item.key === vertical)!} /></MemoryRouter>);
  return tab;
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it("covers the six public solutions in website order", () => {
  expect(solutions.map(({ key, label }) => [key, label])).toEqual(mockCustomers.map(([key, label]) => [key, label]));
  expect(new Set(handoffs.map(({ target }) => target)).size).toBe(18);
});

it.each(handoffs)("opens $label for $vertical with one consistent target", async ({ label, vertical, accountId, accountName, target }) => {
  vi.mocked(apiFetch).mockResolvedValueOnce(Response.json({code}));
  const rows = [
    { ...data.rows[0], id: "ws_other", name: "Other workspace", accountId: "acct_other" },
    { ...data.rows[0], accountId, accountName },
  ];
  const send = vi.fn().mockResolvedValueOnce(Response.json({ ...data, vertical, total: 2, rows, counts: { setup: 2, live: 0, pilot: 0 } }))
    .mockResolvedValueOnce(new Response(null, {status:204}));
  vi.stubGlobal("fetch",send);
  const tab = open(vertical);
  const row = (await screen.findByText(accountName)).closest("details")!;
  fireEvent.click(row.querySelector("summary")!);
  fireEvent.click(label === "Add workspace" ? within(row).getByText(label) : screen.getByText(label));
  await waitFor(() => expect(tab.location.replace).toHaveBeenCalledWith(
    "https://console.vyva.life/sign-in?return_to=" + encodeURIComponent(target)));
  expect(tab.opener).toBeNull();
  expect(apiFetch).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledTimes(2);
  expect(apiFetch).toHaveBeenCalledWith("/api/admin/console-handoff",
    expect.objectContaining({ method:"POST", body:JSON.stringify({target}) }));
  expect(send).toHaveBeenLastCalledWith("https://console.vyva.life/api/v1/platform/admin-handoff",
    expect.objectContaining({ method:"POST", body: JSON.stringify({code,target}), credentials:"include",
      headers: { "Content-Type":"application/json" }, redirect:"error", cache:"no-store" }));
});

it("retries the directory once after SSO so Add workspace is reachable", async () => {
  vi.mocked(apiFetch).mockResolvedValueOnce(Response.json({code}));
  vi.stubGlobal("fetch",vi.fn().mockResolvedValueOnce(new Response(null,{status:403}))
    .mockResolvedValueOnce(new Response(null,{status:204})).mockResolvedValueOnce(Response.json(data)));
  open();
  expect(await screen.findByText("North")).toBeVisible();
  expect(apiFetch).toHaveBeenCalledTimes(1);
});

it("retains normal sign-in and the intended demo if the issuer is unavailable", async () => {
  vi.mocked(apiFetch).mockRejectedValueOnce(Error("offline"));
  vi.stubGlobal("fetch",vi.fn().mockResolvedValueOnce(Response.json(data)));
  const tab = open();
  await screen.findByText("North");
  const link = screen.getByText("New demo").closest("a")!;
  fireEvent.click(link);
  await waitFor(() => expect(tab.location.replace).toHaveBeenCalledWith(link.href));
  expect(fetch).toHaveBeenCalledTimes(1);
});
