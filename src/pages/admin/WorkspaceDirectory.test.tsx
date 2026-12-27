import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import AdminModulesPage from "./AdminModulesPage";
import { solutions } from "./workspaceAdmin";

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { role: "admin", email: "ops@example.test" } }),
}));

const data = {
  vertical: "post_discharge", total: 26, pages: 2,
  counts: { setup: 20, pilot: 1, live: 5 },
  rows: ["North", "South"].map(name => ({
    id: "ws_" + name, name, mode: "setup", status: "active", kind: "customer",
    accountName: "City Hospital", accountId: "account_1", accountStatus: "active",
    readiness: { label: "Setup incomplete", nextStep: "Review settings." },
  })),
};
function open(path = "/admin?module=workspaces&vertical=post_discharge") {
  render(<MemoryRouter initialEntries={[path]}><AdminModulesPage /></MemoryRouter>);
}
afterEach(() => vi.unstubAllGlobals());

it("links each solution to one workspace directory and loads the console session only on selection", async () => {
  const request = vi.fn(async () => Response.json(data));
  vi.stubGlobal("fetch", request);
  open("/admin?area=workspaces");
  for (const { key, label } of solutions) {
    expect(screen.getByText(label).closest("a")).toHaveAttribute("href", "/admin?module=workspaces&vertical=" + key);
  }
  expect(request).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Hospital Discharge"));
  await screen.findByText("North");
  expect(request).toHaveBeenCalledWith(
    expect.stringContaining("https://console.vyva.life/api/v1/platform/workspace-directory?"),
    expect.objectContaining({ credentials: "include", cache: "no-store" }),
  );
  expect(screen.getAllByText("City Hospital")).toHaveLength(2);
  fireEvent.click(screen.getByText("South"));
  const link = screen.getAllByText("Configure workspace")[1].closest("a")!;
  expect(new URL(link.href).searchParams.get("return_to")).toBe("/platform/accounts/account_1?reviewWorkspace=ws_South&section=Workspace");
  expect(link.rel).toBe("noopener noreferrer");
  const add = screen.getAllByText("Add workspace")[1].closest("a")!;
  expect(new URL(add.href).searchParams.get("return_to")).toBe("/platform/accounts/account_1?section=Workspace&addWorkspace=1");
  expect(screen.getAllByText("Account activity")[1].closest("a")!.href).toContain("section%3DActivity");
  expect(screen.getAllByText("Usage & allowances")[1].closest("a")!.href).toContain("allowances%3Faccount%3Daccount_1");
});

it("searches, pages, filters and resets without changing solution", async () => {
  const urls: URL[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    urls.push(new URL(url));
    return Response.json(data);
  });
  open();
  fireEvent.click(await screen.findByText("Next"));
  await screen.findByText("Page 2 of 2");
  expect(urls.at(-1)?.searchParams.get("page")).toBe("2");
  fireEvent.change(screen.getByLabelText("Search workspaces"), { target: { value: " South " } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  fireEvent.change(screen.getByLabelText("Workspace status"), { target: { value: "active" } });
  fireEvent.change(screen.getByLabelText("Account type"), { target: { value: "demos" } });
  fireEvent.click(screen.getByText("Pilot"));
  await waitFor(() => expect(Object.fromEntries(urls.at(-1)!.searchParams)).toEqual({
    q: "South", vertical: "post_discharge", scope: "demos", mode: "pilot", status: "active", page: "1",
  }));
  fireEvent.click(screen.getByText("Clear filters"));
  await waitFor(() => expect(urls.at(-1)?.searchParams.get("scope")).toBe("customers"));
});

it("distinguishes sign-in, mismatched data and an empty directory", async () => {
  vi.stubGlobal("fetch", vi.fn()
    .mockResolvedValueOnce(new Response(null, { status: 403 }))
    .mockResolvedValueOnce(Response.json({ ...data, vertical: "home_care" }))
    .mockResolvedValueOnce(Response.json({ ...data, rows: [], total: 0 })));
  open();
  expect(await screen.findByText("Sign in to Console")).toBeVisible();
  fireEvent.click(screen.getByText("Try again"));
  expect(await screen.findByText("Couldn’t load workspaces")).toBeVisible();
  expect(screen.queryByText("North")).toBeNull();
  fireEvent.click(screen.getByText("Try again"));
  expect(await screen.findByText("No workspaces match this view.")).toBeVisible();
});

it("never loads console records in the unauthenticated preview", () => {
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  open("/dev/admin-modules?module=workspaces&vertical=post_discharge");
  expect(screen.getByText("Preview mode")).toBeVisible();
  expect(request).not.toHaveBeenCalled();
});
