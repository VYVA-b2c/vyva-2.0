import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/queryClient", () => api);

import { buildResponseData, DigitSpanFields } from "./CognitiveAssessmentRunnerPage";
import type { CognitiveAssessmentRunnerTask } from "../../shared/cognitiveAssessmentRunner";

function storyTask(content: Record<string, unknown>): CognitiveAssessmentRunnerTask {
  return {
    id: "story_recall_immediate",
    displayOrder: 2,
    label: "Story recall",
    domain: "Memory",
    taskType: "story_recall",
    contentSource: "item_bank",
    expectedDurationSec: 120,
    content,
    itemBankId: "story-1",
  };
}

function runnerTask(id: string, content: Record<string, unknown>): CognitiveAssessmentRunnerTask {
  return {
    id,
    displayOrder: 1,
    label: id,
    domain: "Assessment",
    taskType: id,
    contentSource: "static",
    expectedDurationSec: 60,
    content,
  };
}

function jsonResponse(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function DigitSpanHarness() {
  const [formState, setFormState] = useState<Record<string, unknown>>({
    forwardSpan: 0,
    backwardSpan: 0,
    digitComplete: false,
  });
  return (
    <DigitSpanFields
      sessionId="11111111-2222-4333-8444-555555555555"
      content={{ forward_prompt: "Repeat them.", backward_prompt: "Reverse them." }}
      formState={formState}
      setFormState={setFormState}
    />
  );
}

beforeEach(() => {
  api.apiFetch.mockReset();
});

describe("CognitiveAssessmentRunnerPage response builder", () => {
  // Scores are computed on the server (shared/cognitiveAssessmentScoring.ts).
  const scorerOwnedKeys = ["score", "max_score", "scoring_method", "idea_units_recalled", "longest_span_forward", "unique_responses"];

  it("sends raw story recall text without scoring it", () => {
    const response = buildResponseData(storyTask({
      title: "Elaine's Window Curtain",
      idea_units: ["subject_elaine", "main_object_window_curtain", "action_clipped", "location_kitchen"],
    }), {
      text: "Elaine clipped the window curtain.",
      storyReadComplete: true,
    });

    expect(response).toEqual({
      text: "Elaine clipped the window curtain.",
      word_count: 5,
      title: "Elaine's Window Curtain",
      delayed: false,
      no_recall: false,
    });
  });

  it("sends no digit span history, sequences, answers or scores", () => {
    const response = buildResponseData(runnerTask("digit_span", {}), {
      forwardSpan: 4,
      backwardSpan: 3,
      digitTrials: [
        { direction: "forward", length: 4, sequence: "3-7-5-1", answer: "3751", expected: "3751", correct: true },
      ],
      digitComplete: true,
    });

    expect(response).toEqual({});
    for (const key of scorerOwnedKeys) expect(response).not.toHaveProperty(key);
  });

  it("sends clock hand placement for the server to compare with the target", () => {
    const response = buildResponseData(runnerTask("clock_drawing", { target_time: "10:11" }), {
      clockHour: "10",
      clockMinute: "11",
      text: "",
    });

    expect(response).toMatchObject({
      target_time: "10:11",
      placed_hour: 10,
      placed_minute: 11,
      placement_complete: true,
      input_method: "clock_hand_placement",
    });
    for (const key of scorerOwnedKeys) expect(response).not.toHaveProperty(key);
  });

  it("sends unanswered questionnaire items as null instead of zero", () => {
    const response = buildResponseData(runnerTask("mood_screen", {
      items: [{ id: "phq2_1", text: "a" }, { id: "phq2_2", text: "b" }],
    }), { answers: { phq2_1: "2" } });

    expect(response.answers).toEqual([{ id: "phq2_1", value: 2 }, { id: "phq2_2", value: null }]);
  });
});

describe("DigitSpanFields Stage 0b client", () => {
  it("loads one server-issued trial and submits only its opaque id plus raw answer", async () => {
    api.apiFetch
      .mockResolvedValueOnce(jsonResponse({
        complete: false,
        trial: {
          id: "aaaaaaaa-1111-4111-8111-111111111111",
          direction: "forward",
          length: 3,
          sequence: "4-8-2",
        },
        summary: { longestSpanForward: 0, longestSpanBackward: 0, answeredTrials: 0 },
      }))
      .mockResolvedValueOnce(jsonResponse({
        accepted: true,
        alreadyAnswered: false,
        correct: true,
        complete: true,
        summary: { longestSpanForward: 3, longestSpanBackward: 0, answeredTrials: 1 },
      }));

    render(<DigitSpanHarness />);

    const show = await screen.findByRole("button", { name: "Show numbers" });
    expect(api.apiFetch).toHaveBeenNthCalledWith(
      1,
      "/api/cognitive-assessment/sessions/11111111-2222-4333-8444-555555555555/digit-span/current",
      { method: "POST" },
    );
    fireEvent.click(show);
    expect(screen.getByText("4 8 2")).toBeInTheDocument();

    await waitFor(() => expect(screen.getByPlaceholderText("Type same order")).toBeInTheDocument(), { timeout: 3000 });
    fireEvent.change(screen.getByPlaceholderText("Type same order"), { target: { value: "482" } });
    fireEvent.click(screen.getByRole("button", { name: "Check answer" }));

    await screen.findByText("Both rounds are complete.");
    expect(api.apiFetch).toHaveBeenNthCalledWith(
      2,
      "/api/cognitive-assessment/sessions/11111111-2222-4333-8444-555555555555/digit-span/answer",
      {
        method: "POST",
        body: JSON.stringify({
          trialId: "aaaaaaaa-1111-4111-8111-111111111111",
          answer: "482",
        }),
      },
    );
    expect(api.apiFetch).toHaveBeenCalledTimes(2);
  });
});
