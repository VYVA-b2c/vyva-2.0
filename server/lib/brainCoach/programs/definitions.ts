import type { ProgramDefinition } from "../core/types.js";

export const brainCoachPrograms: readonly ProgramDefinition[] = [
  {
    key: "memory_and_focus",
    version: "1.0.0",
    name: "Memory and Focus",
    slots: [
      { kind: "activity", activityKey: "face_name_match" },
      { kind: "activity", activityKey: "number_trails" },
    ],
    sessionsWeek: 4,
    sessionTarget: 32,
    minutes: 7,
    signatureActivityKey: "face_name_match",
    needsScreen: true,
    supportedModes: ["screen"],
  },
  {
    key: "calm_and_clear",
    version: "1.0.0",
    name: "Calm and Clear",
    slots: [
      { kind: "activity", activityKey: "breath_garden" },
      { kind: "activity", activityKey: "listen_closely" },
      { kind: "area", area: "memory", maxLevel: 3 },
    ],
    sessionsWeek: 3,
    sessionTarget: 24,
    minutes: 5,
    signatureActivityKey: "breath_garden",
    needsScreen: true,
    supportedModes: ["screen"],
  },
] as const;
