import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiFetch } from "@/lib/queryClient";
import SubscriptionSettings from "./SubscriptionSettings";

vi.mock("@/lib/queryClient", () => ({ apiFetch: vi.fn() }));
vi.mock("@/components/onboarding/PhoneFrame", () => ({
  PhoneFrame: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

const free = { plan_id: "free", name: "Free", price_eur: 0, price_gbp: 0, features: ["brain_training"] };
const plus = { plan_id: "plus", name: "Plus", price_eur: 4499, price_gbp: 0, features: ["daily_checkin"] };
const other = { plan_id: "custom", name: "Custom", price_eur: 1900, price_gbp: 1600 };
const api = vi.mocked(apiFetch);

function show(status: object, plans: object[] = [free, plus]) {
  api.mockImplementation(async (path) => {
    if (path === "/api/billing/plans") return Response.json({ plans });
    if (path === "/api/billing/status") return Response.json(status);
    return Response.json({ error: "Test failure" }, { status: 400 });
  });
  render(<MemoryRouter><SubscriptionSettings /></MemoryRouter>);
}

describe("Plan and billing", () => {
  beforeEach(() => { api.mockReset(); });

  it("shows a paid plan only once and sends existing subscribers to billing management", async () => {
    show({ tier: "plus", status: "active", has_billing_account: true,
      minute_allowance: { allowance_minutes: 150, period_end: "2027-01-18T12:00:00Z" } });
    expect(await screen.findByText("Plus")).toBeVisible();
    expect(screen.getByText("150 minutes included")).toBeVisible();
    expect(screen.queryByText("GBP")).toBeNull();
    expect(screen.queryByTestId("button-subscription-choose-free")).toBeNull();
    fireEvent.click(screen.getByText("Manage billing"));
    expect(await screen.findByText(/Couldn’t open billing/)).toBeVisible();
    expect(api).toHaveBeenCalledWith("/api/billing/portal");
  });

  it("keeps euro packages in euros while allowing sterling for other plans", async () => {
    show({ tier: "free", status: "active" }, [free, plus, other]);
    fireEvent.click(await screen.findByText("GBP"));
    expect(screen.getByText("£16.00 / month")).toBeVisible();
    expect(screen.getByText("€44.99 / month")).toBeVisible();
    fireEvent.click(screen.getByText("Plus"));
    expect(screen.getByText("Daily check-ins")).toBeVisible();
    expect(api).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByText("Choose Plus"));
    await waitFor(() => expect(api).toHaveBeenCalledWith("/api/billing/create-checkout", {
      method: "POST", body: JSON.stringify({ plan_id: "plus", currency: "eur" }),
    }));
    expect(await screen.findByText("Test failure")).toBeVisible();
  });

  it("shows remaining trial time when there is no end date", async () => {
    show({ tier: "plus", status: "trial", trial_days_remaining: 1 });
    expect(await screen.findByText("1 trial day left")).toBeVisible();
    expect(screen.queryByText("Manage billing")).toBeNull();
  });
});
