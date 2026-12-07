import {
  BRAIN_COACH_ASSIGNMENT_SCHEMA_VERSION,
  BRAIN_COACH_TAXONOMY_VERSION,
  brainCoachAssignmentIntentSchema,
  themePrioritiesForGoal,
  type BrainCoachAssignmentIntent,
  type BrainCoachAssignmentThemePriorities,
  type BrainCoachGoal,
  type BrainCoachMode,
  type BrainCoachModePolicy,
  type BrainCoachTheme,
} from "../../shared/brainCoachAssignment.js";
import { engineAreaForDomain } from "../../shared/brainCoachAreas.js";
import type { BrainCoachPlanPreferences } from "./brainCoachPlan.js";

export type B2CAssignmentAdapterInput = {
  preferences: BrainCoachPlanPreferences;
  language?: string | null;
  timezone?: string | null;
  modePolicy?: BrainCoachModePolicy;
  preferredMode?: BrainCoachMode | null;
  fallbackMode?: BrainCoachMode | null;
};

const LOCALES: Record<string, string> = {
  en: "en-GB",
  english: "en-GB",
  es: "es-ES",
  spanish: "es-ES",
  español: "es-ES",
  de: "de-DE",
  german: "de-DE",
  deutsch: "de-DE",
  fr: "fr-FR",
  french: "fr-FR",
  pt: "pt-PT",
  portuguese: "pt-PT",
};

const AREA_THEME: Partial<Record<ReturnType<typeof engineAreaForDomain> & string, BrainCoachTheme>> = {
  memory: "memory",
  focus: "focus_attention",
  words: "language_verbal",
  thinking: "reasoning_problem_solving",
};

function assignmentLocale(value: string | null | undefined) {
  const cleaned = value?.trim();
  if (cleaned && /^[a-z]{2}-[A-Z]{2}$/.test(cleaned)) return cleaned;
  const key = cleaned?.toLocaleLowerCase() ?? "";
  return LOCALES[key] ?? LOCALES[key.split(/[-_\s(]/)[0]!] ?? "en-GB";
}

function clamp(value: unknown, fallback: number, min: number, max: number) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? Math.min(max, Math.max(min, Math.round(numeric))) : fallback;
}

function goalFor(preferences: BrainCoachPlanPreferences): BrainCoachGoal {
  if (preferences.memoryDifficulties === "mild" || preferences.memoryDifficulties === "moderate") {
    return "memory_support";
  }
  return "general_stimulation";
}

function themesFor(preferences: BrainCoachPlanPreferences, goal: BrainCoachGoal): BrainCoachAssignmentThemePriorities {
  const priorities = themePrioritiesForGoal(goal);
  (preferences.preferredDomains ?? []).forEach((domain) => {
    const area = engineAreaForDomain(domain);
    const theme = area ? AREA_THEME[area] : undefined;
    if (theme) priorities[theme] = "high";
  });
  return priorities;
}

function enumValue<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === "string" && allowed.includes(value as T) ? value as T : fallback;
}

function difficulty() {
  return {
    startingLevel: 1,
    minimumLevel: 1,
    maximumLevel: 5,
    adaptation: "automatic" as const,
    guidance: "balanced" as const,
    paused: false,
  };
}

/**
 * Creates a draft of the canonical assignment without changing current B2C
 * behaviour. Existing members remain Touch-only until they explicitly choose
 * Voice or Either in the future configuration UI.
 */
export function b2cPreferencesToAssignmentIntent(input: B2CAssignmentAdapterInput): BrainCoachAssignmentIntent {
  const { preferences } = input;
  const goal = goalFor(preferences);
  const modePolicy = input.modePolicy ?? "touch";
  const targetMinutes = clamp(preferences.sessionLengthMins, 15, 5, 20);
  const enabledModes: BrainCoachMode[] = modePolicy === "either" ? ["touch", "voice"] : [modePolicy];
  const preferredMode = modePolicy === "either" ? input.preferredMode ?? "touch" : modePolicy;
  const fallbackMode = modePolicy === "either"
    ? input.fallbackMode ?? (preferredMode === "touch" ? "voice" : "touch")
    : null;
  const draft: BrainCoachAssignmentIntent = {
    schemaVersion: BRAIN_COACH_ASSIGNMENT_SCHEMA_VERSION,
    taxonomyVersion: BRAIN_COACH_TAXONOMY_VERSION,
    goal,
    themePriorities: themesFor(preferences, goal),
    language: assignmentLocale(input.language),
    modePolicy,
    preferredMode,
    fallbackMode,
    activeFrom: null,
    activeUntil: null,
    cadence: {
      sessionsPerWeek: clamp(preferences.weeklyTargetDays, 3, 1, 7),
      preferredTime: preferences.trainingTime?.trim() || "morning",
      timezone: input.timezone?.trim() || "UTC",
    },
    session: {
      targetMinutes,
      maxActivities: Math.min(4, Math.max(1, Math.ceil(targetMinutes / 5))),
    },
    excludedActivityKeys: [...new Set(preferences.excludedActivityTypes ?? [])].sort(),
    interaction: {
      pace: enumValue(preferences.pace, ["normal", "slower", "very_slow"] as const, "normal"),
      communicationStyle: enumValue(
        preferences.communicationStyle,
        ["standard", "simpler", "very_simple"] as const,
        "standard",
      ),
      variety: enumValue(preferences.variety, ["variety", "repeating"] as const, "variety"),
    },
    difficulty: Object.fromEntries(enabledModes.map((mode) => [mode, difficulty()])),
    assessment: { enabled: false, cadenceWeeks: null },
    reporting: { memberSummary: true, staffSummary: false },
    paused: preferences.caregiverPaused === true,
  };
  return brainCoachAssignmentIntentSchema.parse(draft);
}
