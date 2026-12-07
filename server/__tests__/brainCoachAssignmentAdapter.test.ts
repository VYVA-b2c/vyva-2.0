import { describe, expect, it } from "vitest";
import { b2cPreferencesToAssignmentIntent } from "../lib/brainCoachAssignmentAdapter.js";

describe("B2C Brain Coach assignment adapter", () => {
  it("preserves current members as Touch-only drafts", () => {
    const draft = b2cPreferencesToAssignmentIntent({
      preferences: {
        sessionLengthMins: 15,
        trainingTime: "afternoon",
        memoryDifficulties: "mild",
        cognitiveDiagnosis: "mci",
        pace: "slower",
        variety: "repeating",
        communicationStyle: "simpler",
      },
      language: "English",
      timezone: "Europe/Madrid",
    });

    expect(draft).toMatchObject({
      goal: "memory_support",
      language: "en-GB",
      modePolicy: "touch",
      preferredMode: "touch",
      fallbackMode: null,
      cadence: { sessionsPerWeek: 3, preferredTime: "afternoon", timezone: "Europe/Madrid" },
      session: { targetMinutes: 15, maxActivities: 3 },
      interaction: { pace: "slower", communicationStyle: "simpler", variety: "repeating" },
      difficulty: { touch: { startingLevel: 1, adaptation: "automatic" } },
    });
    expect(draft.difficulty.voice).toBeUndefined();
    // Diagnosis is deliberately absent: it is context, not assignment logic.
    expect(draft).not.toHaveProperty("cognitiveDiagnosis");
  });

  it("maps caregiver focus domains to high theme priorities", () => {
    const draft = b2cPreferencesToAssignmentIntent({
      preferences: { preferredDomains: ["processing_speed", "language"] },
    });
    expect(draft.themePriorities).toMatchObject({
      focus_attention: "high",
      language_verbal: "high",
    });
  });

  it("creates independent Touch and Voice policies for Either", () => {
    const draft = b2cPreferencesToAssignmentIntent({
      preferences: { weeklyTargetDays: 4 },
      modePolicy: "either",
      preferredMode: "voice",
    });
    expect(draft).toMatchObject({
      modePolicy: "either",
      preferredMode: "voice",
      fallbackMode: "touch",
      cadence: { sessionsPerWeek: 4 },
    });
    expect(draft.difficulty.touch).toBeDefined();
    expect(draft.difficulty.voice).toBeDefined();
  });

  it("preserves exclusions instead of restoring the catalogue", () => {
    const draft = b2cPreferencesToAssignmentIntent({
      preferences: { excludedActivityTypes: ["memory_match", "listen_closely", "memory_match"] },
    });
    expect(draft.excludedActivityKeys).toEqual(["listen_closely", "memory_match"]);
  });
});
