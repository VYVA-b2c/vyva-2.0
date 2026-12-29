import { render, screen, fireEvent, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { it, expect, vi } from "vitest";
import AdminMenu from "./AdminMenu";
let email = "ops@example.com";
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { email, role: "admin" } }),
}));
function menu() {
  render(
    <MemoryRouter initialEntries={["/admin/content-review"]}>
      <AdminMenu />
    </MemoryRouter>,
  );
  return within(screen.getByRole("complementary"));
}
it("keeps the active work area and dashboard accessible", () => {
  const links = menu();
  expect(links.getByText("Content")).toHaveAttribute("aria-current", "page");
  expect(links.getByText("Dashboard")).toHaveAttribute("href", "/admin");
  expect(links.getByText("Review queue")).toHaveAttribute(
    "href",
    "/admin?area=review",
  );
  expect(links.getByText("Workspaces")).toHaveAttribute("href", "/admin?area=workspaces");
  expect(links.getAllByRole("link")).toHaveLength(10);
});
it.each([
  ["ops@example.com", false],
  ["karim.assad@mokadigital.net", true],
] as const)("filters search results for %s", (account, allowed) => {
  email = account;
  menu();
  const input = screen.getByPlaceholderText("Search by name or task");
  fireEvent.change(input, { target: { value: "Content review" } });
  expect(screen.getByText("Content review").closest("a")).toHaveAttribute(
    "href",
    "/admin/content-review",
  );
  fireEvent.change(input, { target: { value: "Admin access" } });
  expect(Boolean(screen.queryByText("Admin access"))).toBe(allowed);
});
