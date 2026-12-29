import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { it, expect, vi } from "vitest";
import AdminModulesPage from "./AdminModulesPage";
let email = "ops@example.com";
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { email, role: "admin" } }),
}));
vi.mock("@/lib/queryClient", () => ({
  apiFetch: async (url: string) => ({
    ok: true,
    json: async () =>
      url.endsWith("pending")
        ? { pending: [{ id: "a", proxy_name: "Robin" }] }
        : {
            items: url.endsWith("queue")
              ? [
                  { id: "b", source: "pending", status: "confirmed" },
                  { status: "done" },
                ]
              : [],
          },
  }),
}));
function open(path = "") {
  render(
    <MemoryRouter initialEntries={["/admin" + path]}>
      <AdminModulesPage />
    </MemoryRouter>,
  );
}
it("counts outstanding items and filters the queue", async () => {
  open();
  expect(await screen.findByText("2 items to review")).toBeVisible();
  fireEvent.click(screen.getByText("Open review queue"));
  fireEvent.change(screen.getByLabelText("Search queue"), {
    target: { value: "Robin" },
  });
  expect(screen.getByText("Robin").closest("a")).toHaveAttribute(
    "href",
    "/admin/proxy-pending#review-a",
  );
  expect(screen.queryByText("Task queue", { selector: "b" })).toBeNull();
});
it("preserves external links and separates restricted access", () => {
  open("?area=platform");
  const agent = screen.getByText("Agent Studio").closest("a");
  expect(agent).toHaveAttribute(
    "href",
    "https://www.vyva.life/admin/agent-studio",
  );
  expect(agent).toHaveAttribute("rel", "noopener noreferrer");
  expect(screen.queryByText("Admin access")).toBeNull();
});
it("shows super admin access only in Platform", () => {
  email = "karim.assad@mokadigital.net";
  open("?area=platform");
  expect(screen.getByText("Admin access").closest("a")).toHaveAttribute(
    "href",
    "/admin/users",
  );
});
it("keeps business application and setup links for the six website solutions", () => {
  open("?area=business");
  fireEvent.click(screen.getByText("Business console"));
  expect(screen.getAllByText("Applications")).toHaveLength(6);
  expect(screen.getAllByText("Set Up")).toHaveLength(6);
  expect(screen.getAllByText("Workspaces")[1].closest("a")).toHaveAttribute(
    "href", "/admin?module=workspaces&vertical=post_discharge",
  );
  expect(screen.getAllByText("Applications")[1]).toHaveAttribute(
    "href",
    "https://console.vyva.life/sign-in?return_to=%2Fplatform%2Fself-service%3Fvertical%3Dpost_discharge",
  );
});
