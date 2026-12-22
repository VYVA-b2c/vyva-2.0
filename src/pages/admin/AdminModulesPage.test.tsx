import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import AdminModulesPage from "./AdminModulesPage";

let authEmail = "ops@example.com";

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "admin-1", email: authEmail, role: "admin" },
    logout: vi.fn(),
  }),
}));

function renderPage() {
  return render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <AdminModulesPage />
    </MemoryRouter>,
  );
}

describe("AdminModulesPage", () => {
  it("groups admin tools into clear modules", () => {
    authEmail = "ops@example.com";
    renderPage();

    expect(screen.getByRole("heading", { name: "B2C – People & access" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "B2B – Business console" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Marketing & communications" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Content & experiences" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Concierge operations" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Platform readiness" })).toBeInTheDocument();

    expect(screen.getByRole("link", { name: "Marketing" })).toHaveAttribute("href", "/admin/marketing");
    expect(screen.getByRole("link", { name: "Email replies" })).toHaveAttribute("href", "/admin/concierge-email-replies");
    expect(screen.getByRole("link", { name: "Hero messages" })).toHaveAttribute("href", "/admin/hero-messages");
    expect(screen.getByRole("link", { name: "Task queue" })).toHaveAttribute("href", "/admin/concierge-queue");
    const conciergeOperations = screen.getByRole("heading", { name: "Concierge operations" }).closest("article")!;
    expect(within(conciergeOperations).getByRole("link", { name: "Concierge readiness" })).toHaveAttribute(
      "href",
      "/admin/concierge-readiness",
    );
    const platformReadiness = screen.getByRole("heading", { name: "Platform readiness" }).closest("article")!;
    expect(within(platformReadiness).queryByRole("link", { name: "Concierge readiness" })).not.toBeInTheDocument();
    const businessConsole = screen.getByRole("heading", { name: "B2B – Business console" }).closest("article")!;
    expect(within(businessConsole).queryByRole("link", { name: "Agent Studio" })).not.toBeInTheDocument();
    expect(within(platformReadiness).getByRole("link", { name: "Agent Studio" })).toHaveAttribute(
      "href",
      "https://www.vyva.life/admin/agent-studio",
    );
    expect(within(platformReadiness).getByRole("link", { name: "Agent Studio" })).toHaveAttribute("target", "_blank");
    expect(within(platformReadiness).getByRole("link", { name: "Agent Studio" })).toHaveAttribute(
      "rel",
      "noopener noreferrer",
    );
    expect(screen.queryByRole("link", { name: /welcome module/i })).not.toBeInTheDocument();
  });

  it("keeps admin-user management restricted to the super admin", () => {
    authEmail = "ops@example.com";
    const regularAdmin = renderPage();
    expect(screen.queryByRole("link", { name: "Admin users" })).not.toBeInTheDocument();
    regularAdmin.unmount();

    authEmail = "karim.assad@mokadigital.net";
    renderPage();
    const peopleAndAccess = screen.getByRole("heading", { name: "B2C – People & access" }).closest("article")!;
    expect(within(peopleAndAccess).queryByRole("link", { name: "Admin users" })).not.toBeInTheDocument();
    const platformReadiness = screen.getByRole("heading", { name: "Platform readiness" }).closest("article")!;
    expect(within(platformReadiness).getByRole("link", { name: "Admin users" })).toHaveAttribute("href", "/admin/users");
  });

  it("opens Console with all six verticals and their application review links", () => {
    renderPage();
    expect(screen.queryByRole("heading", { name: "Hospital applications" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("link", { name: "Open console", exact: true }));

    expect(screen.getByRole("heading", { name: "Console", level: 1 })).toBeInTheDocument();
    for (const name of ["Home Care", "Hospital Discharge", "Senior Living", "Community Support", "Safety Support", "Emergency Response"]) {
      expect(screen.getByRole("heading", { name, level: 2 })).toBeInTheDocument();
    }
    const hospital = screen.getByRole("heading", { name: "Hospital Discharge" }).closest("article")!;
    const applications = within(hospital).getByRole("link", { name: "Applications" });
    expect(applications).toHaveAttribute("href", "https://console.vyva.life/sign-in?return_to=%2Fplatform%2Fself-service%3Fvertical%3Dpost_discharge");
    expect(applications).toHaveAttribute("target", "_blank");
    expect(applications).toHaveAttribute("rel", "noopener noreferrer");

    const setupLinks = screen.getAllByRole("link", { name: "Set Up", exact: true });
    expect(setupLinks).toHaveLength(6);
    const products = setupLinks.map((link) => {
      const returnTo = new URL(link.getAttribute("href")!).searchParams.get("return_to")!;
      expect(link).toHaveAttribute("target", "_blank");
      expect(new URL(returnTo, "https://console.vyva.life").pathname).toBe("/platform/accounts/new");
      return new URL(returnTo, "https://console.vyva.life").searchParams.get("product");
    });
    expect(new Set(products).size).toBe(6);
    const applicationLinks = screen.getAllByRole("link", { name: "Applications", exact: true });
    expect(applicationLinks).toHaveLength(6);
    expect(applicationLinks.map((link) => {
      const returnTo = new URL(link.getAttribute("href")!).searchParams.get("return_to")!;
      const destination = new URL(returnTo, "https://console.vyva.life");
      expect(destination.pathname).toBe("/platform/self-service");
      return destination.searchParams.get("vertical");
    })).toEqual(products);
    expect(screen.getByRole("link", { name: "Admin home" })).toHaveAttribute("href", "/admin");
  });
});
