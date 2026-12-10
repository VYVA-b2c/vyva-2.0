import { describe, expect, it } from "vitest";
import {
  inspectDigitSpanProgress,
  scoreDigitSpanAnswer,
  type StoredDigitSpanTrial,
} from "./cognitiveAssessmentDigitSpan.js";

const CONTENT = {
  forward_trials: [
    { length: 3, sequences: ["4-8-2", "6-1-9"] },
    { length: 4, sequences: ["3-7-5-1", "8-2-9-4"] },
  ],
  backward_trials: [
    { length: 2, sequences: ["2-4", "5-8"] },
    { length: 3, sequences: ["6-2-9", "4-1-7"] },
  ],
};

function row(
  ordinal: number,
  direction: "forward" | "backward",
  length: number,
  attempt: 1 | 2,
  sequenceIndex: number,
  correct: boolean | null,
): StoredDigitSpanTrial {
  return {
    id: `00000000-0000-4000-8000-${String(ordinal).padStart(12, "0")}`,
    direction,
    length,
    attempt,
    ordinal,
    sequence_index: sequenceIndex,
    correct,
  };
}

describe("digit-span authoritative progression", () => {
  it("starts with only the first forward sequence", () => {
    const progress = inspectDigitSpanProgress(CONTENT, []);
    expect(progress.next).toMatchObject({
      direction: "forward",
      length: 3,
      attempt: 1,
      sequenceIndex: 0,
      sequence: "4-8-2",
    });
    expect(progress.complete).toBe(false);
  });

  it("uses the second sequence after the first failure, then advances after a correct retry", () => {
    const retry = inspectDigitSpanProgress(CONTENT, [row(0, "forward", 3, 1, 0, false)]);
    expect(retry.next).toMatchObject({ length: 3, attempt: 2, sequenceIndex: 1, sequence: "6-1-9" });

    const nextLength = inspectDigitSpanProgress(CONTENT, [
      row(0, "forward", 3, 1, 0, false),
      row(1, "forward", 3, 2, 1, true),
    ]);
    expect(nextLength.next).toMatchObject({ direction: "forward", length: 4, attempt: 1, sequenceIndex: 2 });
    expect(nextLength.summary.longestSpanForward).toBe(3);
  });

  it("switches to backward only after two failures at one forward length", () => {
    const progress = inspectDigitSpanProgress(CONTENT, [
      row(0, "forward", 3, 1, 0, false),
      row(1, "forward", 3, 2, 1, false),
    ]);
    expect(progress.next).toMatchObject({ direction: "backward", length: 2, attempt: 1, sequenceIndex: 4 });
  });

  it("finishes after the backward ladder ends and derives both longest spans", () => {
    const progress = inspectDigitSpanProgress(CONTENT, [
      row(0, "forward", 3, 1, 0, true),
      row(1, "forward", 4, 1, 2, true),
      row(2, "backward", 2, 1, 4, true),
      row(3, "backward", 3, 1, 6, true),
    ]);
    expect(progress.complete).toBe(true);
    expect(progress.next).toBeNull();
    expect(progress.summary).toEqual({ longestSpanForward: 4, longestSpanBackward: 3, answeredTrials: 4 });
  });

  it("rejects a fabricated skip instead of deriving from it", () => {
    expect(() => inspectDigitSpanProgress(CONTENT, [row(0, "forward", 4, 1, 2, true)]))
      .toThrow("not a valid server-issued prefix");
  });

  it("keeps an outstanding trial stable across reloads", () => {
    const issued = [row(0, "forward", 3, 1, 0, null)];
    expect(inspectDigitSpanProgress(CONTENT, issued).outstanding?.trial.sequence).toBe("4-8-2");
    expect(inspectDigitSpanProgress(CONTENT, issued).outstanding?.trial.sequence).toBe("4-8-2");
  });

  it("scores forward and backward answers server-side", () => {
    const forward = inspectDigitSpanProgress(CONTENT, []).next!;
    expect(scoreDigitSpanAnswer(forward, "482")).toBe(true);
    expect(scoreDigitSpanAnswer(forward, "284")).toBe(false);

    const backward = inspectDigitSpanProgress(CONTENT, [
      row(0, "forward", 3, 1, 0, false),
      row(1, "forward", 3, 2, 1, false),
    ]).next!;
    expect(scoreDigitSpanAnswer(backward, "42")).toBe(true);
    expect(scoreDigitSpanAnswer(backward, "24")).toBe(false);
  });
});
