import type { ProgramDefinition } from "../core/types.js";

export const brainCoachPrograms: readonly ProgramDefinition[] = [
  {
    key: "memory_and_focus",
    name: "Memory and Focus",
    slots: [
      { kind: "area", area: "memory" },
      { kind: "area", area: "focus" },
      { kind: "activity", activityKey: "face_name_match" },
    ],
    sessionsWeek: 4,
    sessionTarget: 32,
    minutes: 7,
    signatureActivityKey: "face_name_match",
    needsScreen: true,
  },
  {
    key: "calm_and_clear",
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
  },
  {
    key: "touch_memory_pilot_v1",
    name: "Touch Memory Pilot v1",
    slots: [
      { kind: "activity", activityKey: "memory_match" },
      { kind: "activity", activityKey: "word_recall" },
      { kind: "activity", activityKey: "sequence_memory" },
    ],
    sessionsWeek: 3,
    sessionTarget: 12,
    minutes: 6,
    signatureActivityKey: "memory_match",
    needsScreen: true,
  },
  {
    key: "touch_focus_pilot_v1",
    name: "Touch Focus Pilot v1",
    slots: [
      { kind: "activity", activityKey: "number_trails" },
      { kind: "activity", activityKey: "dual_task_walk" },
      { kind: "activity", activityKey: "listen_closely" },
    ],
    sessionsWeek: 3,
    sessionTarget: 12,
    minutes: 7,
    signatureActivityKey: "number_trails",
    needsScreen: true,
  },
] as const;
