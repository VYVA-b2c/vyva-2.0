import { describe, expect, it } from "vitest";
import {
  BRAIN_COACH_ASSIGNMENT_SCHEMA_VERSION,
  BRAIN_COACH_TAXONOMY_VERSION,
  brainCoachAssignmentIntentSchema,
  compileBrainCoachAssignment,
  themePrioritiesForGoal,
  type BrainCoachAssignmentIntent,
  type BrainCoachEligibleActivity,
} from "./brainCoachAssignment";

function intent(overrides: Partial<BrainCoachAssignmentIntent> = {}): BrainCoachAssignmentIntent {
  return {
    schemaVersion: BRAIN_COACH_ASSIGNMENT_SCHEMA_VERSION,
    taxonomyVersion: BRAIN_COACH_TAXONOMY_VERSION,
    goal: "mixed",
    themePriorities: themePrioritiesForGoal("mixed"),
    language: "en-GB",
    modePolicy: "either",
    preferredMode: "touch",
    fallbackMode: "voice",
    cadence: { sessionsPerWeek: 3, preferredTime: "morning", timezone: "Europe/Madrid" },
    session: { targetMinutes: 10, maxActivities: 3 },
    excludedActivityKeys: [],
    interaction: { pace: "normal", communicationStyle: "standard", variety: "variety" },
    difficulty: {
      touch: { startingLevel: 2, minimumLevel: 1, maximumLevel: 4, adaptation: "automatic", guidance: "balanced", paused: false },
      voice: { startingLevel: 2, minimumLevel: 1, maximumLevel: 4, adaptation: "automatic", guidance: "balanced", paused: false },
    },
    paused: false,
    ...overrides,
  };
}

function activity(overrides: Partial<BrainCoachEligibleActivity> = {}): BrainCoachEligibleActivity {
  return {
    activityKey: "memory_match",
    contentVersion: "v1",
    area: "memory",
    mode: "touch",
    language: "en-GB",
    level: 2,
    releasedContentCount: 4,
    active: true,
    released: true,
    ...overrides,
  };
}

describe("Brain Coach assignment intent", () => {
  it("seeds the agreed themes from each engagement goal", () => {
    expect(themePrioritiesForGoal("memory_support")).toMatchObject({ memory: "high", everyday_thinking: "standard" });
    expect(themePrioritiesForGoal("attention_support")).toMatchObject({ focus_attention: "high", reasoning_problem_solving: "standard" });
    expect(themePrioritiesForGoal("language")).toMatchObject({ language_verbal: "high", memory: "standard" });
  });

  it("requires Either to have different preferred and fallback modes", () => {
    const result = brainCoachAssignmentIntentSchema.safeParse(intent({ fallbackMode: "touch" }));
    expect(result.success).toBe(false);
  });

  it("requires locked difficulty to use one exact level", () => {
    const value = intent();
    value.difficulty.voice = { startingLevel: 2, minimumLevel: 1, maximumLevel: 2, adaptation: "locked", guidance: "balanced", paused: false };
    expect(brainCoachAssignmentIntentSchema.safeParse(value).success).toBe(false);
  });
});

describe("Brain Coach assignment compiler", () => {
  const inventory = [
    activity({ activityKey: "memory_match", area: "memory", mode: "touch" }),
    activity({ activityKey: "listen_closely", area: "focus", mode: "touch" }),
    activity({ activityKey: "number_trails", area: "thinking", mode: "touch" }),
    activity({ activityKey: "reverse_digits", area: "memory", mode: "voice" }),
    activity({ activityKey: "target_counting", area: "focus", mode: "voice" }),
    activity({ activityKey: "spoken_riddles", area: "thinking", mode: "voice" }),
  ];

  it("compiles deterministic mode-specific activity slots", () => {
    const first = compileBrainCoachAssignment(intent(), inventory);
    const second = compileBrainCoachAssignment(intent(), [...inventory].reverse());

    expect(first.status).toBe("amber");
    expect(first.modes.touch?.slots.map((slot) => slot.activityKey)).toEqual(
      second.modes.touch?.slots.map((slot) => slot.activityKey),
    );
    expect(first.modes.voice?.slots).toHaveLength(3);
    expect(first.modes.voice?.slots.every((slot) => slot.mode === "voice" && slot.level === 2)).toBe(true);
    expect(first.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "theme_unavailable", theme: "language_verbal" }),
    ]));
  });

  it("never substitutes an unselected theme", () => {
    const memoryOnly = intent({
      modePolicy: "touch",
      preferredMode: "touch",
      fallbackMode: null,
      themePriorities: {
        memory: "high",
        focus_attention: "off",
        language_verbal: "off",
        reasoning_problem_solving: "off",
        everyday_thinking: "off",
        orientation: "off",
      },
      difficulty: { touch: intent().difficulty.touch },
    });
    const compiled = compileBrainCoachAssignment(memoryOnly, inventory);
    expect(compiled.modes.touch?.slots.map((slot) => slot.activityKey)).toEqual(["memory_match"]);
    expect(compiled.modes.touch?.slots).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ activityKey: "listen_closely" }),
    ]));
  });

  it("blocks instead of restoring excluded activities", () => {
    const compiled = compileBrainCoachAssignment(
      intent({ excludedActivityKeys: inventory.map((entry) => entry.activityKey) }),
      inventory,
    );
    expect(compiled.status).toBe("red");
    expect(compiled.modes.touch?.slots).toEqual([]);
    expect(compiled.modes.voice?.slots).toEqual([]);
  });

  it("blocks a mode when language and level have no eligible released content", () => {
    const compiled = compileBrainCoachAssignment(intent({ language: "es-ES" }), inventory);
    expect(compiled.status).toBe("red");
    expect(compiled.modes.touch?.status).toBe("red");
    expect(compiled.modes.voice?.status).toBe("red");
  });

  it("allows Either as amber when exactly one mode is deliverable", () => {
    const compiled = compileBrainCoachAssignment(intent(), inventory.filter((entry) => entry.mode === "touch"));
    expect(compiled.status).toBe("amber");
    expect(compiled.issues).toEqual(expect.arrayContaining([expect.objectContaining({ code: "fallback_only" })]));
  });

  it("does not assume which released version is approved", () => {
    const compiled = compileBrainCoachAssignment(
      intent({ modePolicy: "voice", preferredMode: "voice", fallbackMode: null, difficulty: { voice: intent().difficulty.voice } }),
      [
        activity({ activityKey: "reverse_digits", area: "memory", mode: "voice", contentVersion: "v1" }),
        activity({ activityKey: "reverse_digits", area: "memory", mode: "voice", contentVersion: "v2" }),
      ],
    );
    expect(compiled.status).toBe("red");
    expect(compiled.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "ambiguous_release", activityKey: "reverse_digits" }),
    ]));
  });
});
