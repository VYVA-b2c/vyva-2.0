import {
  BRAIN_COACH_ASSIGNMENT_SCHEMA_VERSION,
  BRAIN_COACH_TAXONOMY_VERSION,
  themePrioritiesForGoal,
  type BrainCoachAssignmentIntent,
  type BrainCoachAssignmentStatus,
  type BrainCoachAssignmentThemePriorities,
  type BrainCoachCompiledAssignment,
  type BrainCoachGoal,
  type BrainCoachMode,
  type BrainCoachModePolicy,
} from "../../shared/brainCoachAssignment";
import { apiFetch } from "@/lib/queryClient";

export type B2CBrainCoachAssignmentChoices = {
  goal: BrainCoachGoal;
  themePriorities: BrainCoachAssignmentThemePriorities;
  modePolicy: BrainCoachModePolicy;
  sessionsPerWeek: number;
  difficultyGuidance: Record<BrainCoachMode, "gentler" | "balanced" | "challenging">;
};

export type B2CBrainCoachProfilePreferences = {
  sessionLengthMins: number;
  trainingTime: string;
  pace: string;
  variety: string;
  communicationStyle: string;
};

export type BrainCoachAssignmentVersionView = {
  assignmentId: string;
  version: number;
  createdAt: string;
  lastActivatedAt: string;
  state: "active" | "paused" | "closed";
  previewStatus: BrainCoachAssignmentStatus;
  intent: BrainCoachAssignmentIntent;
  programs: Partial<Record<BrainCoachMode, string>>;
};

function normalizedLocale(value: string) {
  if (/^[a-z]{2}-[A-Z]{2}$/.test(value)) return value;
  const root = value.slice(0, 2).toLowerCase();
  return ({ en: "en-GB", es: "es-ES", de: "de-DE", fr: "fr-FR", pt: "pt-PT" } as Record<string, string>)[root] ?? "en-GB";
}

function difficulty(guidance: B2CBrainCoachAssignmentChoices["difficultyGuidance"][BrainCoachMode]) {
  return {
    startingLevel: 1,
    minimumLevel: 1,
    maximumLevel: 5,
    adaptation: "automatic" as const,
    guidance,
    paused: false,
  };
}

export function activityCapForMinutes(minutes: number) {
  if (minutes <= 5) return 1;
  if (minutes <= 10) return 2;
  if (minutes <= 15) return 3;
  return 4;
}

export function createB2CBrainCoachAssignmentIntent(input: {
  choices: B2CBrainCoachAssignmentChoices;
  preferences: B2CBrainCoachProfilePreferences;
  language?: string;
  timezone?: string;
}): BrainCoachAssignmentIntent {
  const { choices, preferences } = input;
  const enabledModes: BrainCoachMode[] = choices.modePolicy === "either" ? ["touch", "voice"] : [choices.modePolicy];
  const preferredMode: BrainCoachMode = choices.modePolicy === "voice" ? "voice" : "touch";
  return {
    schemaVersion: BRAIN_COACH_ASSIGNMENT_SCHEMA_VERSION,
    taxonomyVersion: BRAIN_COACH_TAXONOMY_VERSION,
    goal: choices.goal,
    themePriorities: choices.themePriorities,
    language: normalizedLocale(input.language ?? "en-GB"),
    modePolicy: choices.modePolicy,
    preferredMode,
    fallbackMode: choices.modePolicy === "either" ? "voice" : null,
    cadence: {
      sessionsPerWeek: choices.sessionsPerWeek,
      preferredTime: preferences.trainingTime || "no_preference",
      timezone: input.timezone || "UTC",
    },
    session: {
      targetMinutes: preferences.sessionLengthMins,
      maxActivities: activityCapForMinutes(preferences.sessionLengthMins),
    },
    excludedActivityKeys: [],
    interaction: {
      pace: preferences.pace === "slower" || preferences.pace === "very_slow" ? preferences.pace : "normal",
      communicationStyle: preferences.communicationStyle === "simpler" || preferences.communicationStyle === "very_simple"
        ? preferences.communicationStyle
        : "standard",
      variety: preferences.variety === "repeating" ? "repeating" : "variety",
    },
    difficulty: Object.fromEntries(enabledModes.map((mode) => [mode, difficulty(choices.difficultyGuidance[mode])])),
    reporting: { memberSummary: true, staffSummary: false },
    paused: false,
  };
}

export function defaultB2CBrainCoachAssignmentChoices(goal: BrainCoachGoal = "general_stimulation"): B2CBrainCoachAssignmentChoices {
  return {
    goal,
    themePriorities: themePrioritiesForGoal(goal),
    modePolicy: "touch",
    sessionsPerWeek: 3,
    difficultyGuidance: { touch: "balanced", voice: "balanced" },
  };
}

async function responseJson<T>(response: Response): Promise<T> {
  const data = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(data.error ?? "Brain Coach assignment request failed");
  return data;
}

export async function previewB2CBrainCoachAssignment(intent: BrainCoachAssignmentIntent) {
  return responseJson<{ preview: BrainCoachCompiledAssignment }>(await apiFetch("/api/brain-coach/assignments/preview", {
    method: "POST",
    body: JSON.stringify({ intent }),
  }));
}

export async function activateB2CBrainCoachAssignment(intent: BrainCoachAssignmentIntent, acknowledgeAmber: boolean) {
  return responseJson<{ assignment: BrainCoachAssignmentVersionView; preview: BrainCoachCompiledAssignment }>(
    await apiFetch("/api/brain-coach/assignments/activate", {
      method: "POST",
      body: JSON.stringify({ intent, acknowledgeAmber }),
    }),
  );
}

export async function loadCurrentB2CBrainCoachAssignment() {
  return responseJson<{ assignment: BrainCoachAssignmentVersionView | null }>(
    await apiFetch("/api/brain-coach/assignments/current"),
  );
}
