import { describe, expect, it } from "vitest";
import { themePrioritiesForGoal } from "../../shared/brainCoachAssignment";
import {
  activityCapForMinutes,
  createB2CBrainCoachAssignmentIntent,
  defaultB2CBrainCoachAssignmentChoices,
} from "./brainCoachAssignments";

describe("B2C Brain Coach assignment adapter", () => {
  it("maps the shared time budget to an activity cap", () => {
    expect([5, 10, 15, 20].map(activityCapForMinutes)).toEqual([1, 2, 3, 4]);
  });

  it("keeps Touch and Voice difficulty independent for Either", () => {
    const choices = defaultB2CBrainCoachAssignmentChoices("memory_support");
    choices.modePolicy = "either";
    choices.difficultyGuidance.touch = "gentler";
    choices.difficultyGuidance.voice = "challenging";
    const draft = createB2CBrainCoachAssignmentIntent({
      choices,
      preferences: {
        sessionLengthMins: 10,
        trainingTime: "morning",
        pace: "slower",
        variety: "repeating",
        communicationStyle: "simpler",
      },
      language: "en",
      timezone: "Europe/Madrid",
    });

    expect(draft).toMatchObject({
      goal: "memory_support",
      themePriorities: themePrioritiesForGoal("memory_support"),
      language: "en-GB",
      modePolicy: "either",
      preferredMode: "touch",
      fallbackMode: "voice",
      session: { targetMinutes: 10, maxActivities: 2 },
      difficulty: {
        touch: { guidance: "gentler" },
        voice: { guidance: "challenging" },
      },
    });
    expect(draft.difficulty.touch).not.toBe(draft.difficulty.voice);
  });
});
