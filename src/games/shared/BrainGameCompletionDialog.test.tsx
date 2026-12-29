import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import BrainGameCompletionDialog from "./BrainGameCompletionDialog";

describe("Brain Coach results", () => {
  it("shows the main result and save warnings before opening the breakdown", () => {
    render(
      <BrainGameCompletionDialog
        title="Good round!"
        metrics={[{ label: "Overall", value: "90%" }, { label: "Points", value: 900 }]}
        summary="Two rounds to go"
        notice="Could not save this round"
      />,
    );
    expect(screen.getByText("90%")).toBeVisible();
    expect(screen.getByRole("status")).toHaveTextContent("Could not save this round");
    const toggle = screen.getByText("Round details");
    expect(screen.getByText("Points")).not.toBeVisible();
    fireEvent.click(toggle);
    expect(screen.getByText("Points")).toBeVisible();
    expect(screen.getByText("Two rounds to go")).toBeVisible();
  });

  it("keeps both tasks visible and retains the next level and replay actions", () => {
    const next = vi.fn();
    const replay = vi.fn();
    render(
      <BrainGameCompletionDialog
        title="Great work!"
        metrics={[{ label: "Counting", value: "80%" }, { label: "Matching", value: "90%" }]}
        highlightCount={2}
        nextLevelLabel="Next level 2"
        nextLevelDisplayLabel="Next level"
        onNextLevel={next}
        replayLabel="Play again"
        onReplay={replay}
      />,
    );
    expect(screen.getByText("80%")).toBeVisible();
    expect(screen.getByText("90%")).toBeVisible();
    expect(screen.queryByText("Round details")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Next level 2" }));
    fireEvent.click(screen.getByRole("button", { name: "Play again" }));
    expect(next).toHaveBeenCalledOnce();
    expect(replay).toHaveBeenCalledOnce();
  });

  it("keeps unscored sessions free of stats and routes back to the assessment", () => {
    const back = vi.fn();
    render(
      <BrainGameCompletionDialog
        title="Breathing complete"
        summary="Two minutes of calm breathing."
        assessmentReturnLabel="Back to results"
        onAssessmentReturn={back}
      />,
    );
    expect(screen.getByText("Two minutes of calm breathing.")).toBeVisible();
    expect(screen.queryByText("Round details")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back to results" }));
    expect(back).toHaveBeenCalledOnce();
  });
});
