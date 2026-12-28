/** @vitest-environment-options {"url":"https://v2.vyva.life/admin"} */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { apiFetch } from "@/lib/queryClient";
import WorkspaceDirectory from "./WorkspaceDirectory";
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

it.each(solutions.flatMap(({key}) => [
  ["New customer", key, "/platform/accounts/new?product=" + key],
  ["New demo", key, "/platform/accounts/new?product=" + key + "&classification=demo"],
  ["Add workspace", key, "/platform/accounts/account_1?section=Workspace&addWorkspace=1&product=" + key],
]))("opens %s for %s using the exact same target for issue, exchange and continuation", async (label, vertical, target) => {
  vi.mocked(apiFetch).mockResolvedValueOnce(Response.json({code}));
  const send = vi.fn().mockResolvedValueOnce(Response.json({...data,vertical})).mockResolvedValueOnce(new Response(null,{status:204}));
  vi.stubGlobal("fetch",send);
  const tab = open(vertical);
  fireEvent.click(await screen.findByText("North"));
  fireEvent.click(screen.getByText(label));
  await waitFor(() => expect(tab.location.replace).toHaveBeenCalledWith(
    "https://console.vyva.life/sign-in?return_to=" + encodeURIComponent(target)));
  expect(tab.opener).toBeNull();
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
