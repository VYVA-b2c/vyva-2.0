import { describe, expect, it } from "vitest";
import { redactBrainCoachPayload } from "./contentRedaction.js";

describe("redactBrainCoachPayload", () => {
  it("only exposes presentation fields for riddles", () => {
    const result = redactBrainCoachPayload("riddles", {
      riddle: "Synthetic test prompt",
      hint: "Synthetic test hint",
      topic: "test",
      answer: "SYNTHETIC_TEST_ONLY",
      accepted_answers: ["SYNTHETIC_TEST_ONLY"],
      unrelated_private_field: "must not escape",
    });

    expect(result).toEqual({
      riddle: "Synthetic test prompt",
      hint: "Synthetic test hint",
      topic: "test",
    });
  });

  it("removes remember-later answer data from nested filler entries", () => {
    const result = redactBrainCoachPayload("remember_later", {
      filler_stream: [
        { type: "shape", value: "circle", matches_rule: true },
        { type: "shape", value: "square", matches_rule: false },
      ],
    });

    expect(result).toEqual({
      filler_stream: [
        { type: "shape", value: "circle" },
        { type: "shape", value: "square" },
      ],
    });
  });

  it("returns null for an absent payload", () => {
    expect(redactBrainCoachPayload("riddles", null)).toBeNull();
  });
});
