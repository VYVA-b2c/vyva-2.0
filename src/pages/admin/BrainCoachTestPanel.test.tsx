import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { postJson } from "@/lib/brainCoachDashboardApi";
import BrainCoachTestPanel from "./BrainCoachTestPanel";

vi.mock("@/lib/brainCoachDashboardApi", () => ({ postJson: vi.fn() }));
vi.mock("./AdminPageHeader", () => ({ default: () => null }));

describe("Brain Coach test panel", () => {
  it("runs only on demand and clears stale replies on retry", async () => {
    vi.mocked(postJson).mockResolvedValueOnce([
      { title: "Word Recall", expected: "50/100", message: "Your score was 40/100.", status: "Fail" },
    ]).mockRejectedValueOnce(new Error("Service unavailable"));
    render(<BrainCoachTestPanel />);
    expect(postJson).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Run comparison" }));
    expect(await screen.findByText("Your score was 40/100.")).toBeTruthy();
    expect(screen.getByText("Expected 50/100")).toBeTruthy();
    expect(screen.getByText("Fail")).toBeTruthy();
    expect(postJson).toHaveBeenCalledWith("/comparison", {});
    fireEvent.click(screen.getByRole("button", { name: "Run again" }));
    expect(await screen.findByText("Service unavailable")).toBeTruthy();
    expect(screen.queryByText("Your score was 40/100.")).toBeNull();
  });
});
