import { z } from "zod";

export const BRAIN_COACH_ASSIGNMENT_SCHEMA_VERSION = 1 as const;
export const BRAIN_COACH_TAXONOMY_VERSION = "2026-12-07" as const;

export const BRAIN_COACH_GOALS = [
  "general_stimulation",
  "memory_support",
  "attention_support",
  "language",
  "mixed",
] as const;

export const BRAIN_COACH_THEMES = [
  "memory",
  "focus_attention",
  "language_verbal",
  "reasoning_problem_solving",
  "everyday_thinking",
  "orientation",
] as const;

export const BRAIN_COACH_MODES = ["touch", "voice"] as const;
export const BRAIN_COACH_MODE_POLICIES = ["touch", "voice", "either"] as const;
export const BRAIN_COACH_THEME_PRIORITIES = ["off", "standard", "high"] as const;
export const BRAIN_COACH_ENGINE_AREAS = ["memory", "words", "focus", "thinking", "calm"] as const;
/** Activities whose current components consume server-served engine steps. */
export const BRAIN_COACH_TOUCH_ENGINE_ACTIVITY_KEYS = ["face_name_match", "number_trails"] as const;
/** The controlled Development Voice pilot; expanding it is a separate release decision. */
export const BRAIN_COACH_VOICE_PILOT_ACTIVITY_KEYS = ["reverse_digits", "immediate_story_recall"] as const;

export type BrainCoachGoal = (typeof BRAIN_COACH_GOALS)[number];
export type BrainCoachTheme = (typeof BRAIN_COACH_THEMES)[number];
export type BrainCoachMode = (typeof BRAIN_COACH_MODES)[number];
export type BrainCoachModePolicy = (typeof BRAIN_COACH_MODE_POLICIES)[number];
export type BrainCoachThemePriority = (typeof BRAIN_COACH_THEME_PRIORITIES)[number];
export type BrainCoachAssignmentStatus = "green" | "amber" | "red";
export type BrainCoachAssignmentThemePriorities = Record<BrainCoachTheme, BrainCoachThemePriority>;

const goalSchema = z.enum(BRAIN_COACH_GOALS);
const themePrioritySchema = z.enum(BRAIN_COACH_THEME_PRIORITIES);
const modeSchema = z.enum(BRAIN_COACH_MODES);
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const themePrioritiesSchema = z.object({
  memory: themePrioritySchema,
  focus_attention: themePrioritySchema,
  language_verbal: themePrioritySchema,
  reasoning_problem_solving: themePrioritySchema,
  everyday_thinking: themePrioritySchema,
  orientation: themePrioritySchema,
}).strict();

const difficultyPolicySchema = z.object({
  startingLevel: z.number().int().min(1).max(5),
  minimumLevel: z.number().int().min(1).max(5),
  maximumLevel: z.number().int().min(1).max(5),
  adaptation: z.enum(["automatic", "locked"]),
  guidance: z.enum(["gentler", "balanced", "challenging"]),
  paused: z.boolean(),
}).strict().superRefine((value, context) => {
  if (value.minimumLevel > value.startingLevel || value.startingLevel > value.maximumLevel) {
    context.addIssue({
      code: "custom",
      message: "The starting level must be inside the configured level bounds",
    });
  }
  if (value.adaptation === "locked" && (
    value.minimumLevel !== value.startingLevel || value.maximumLevel !== value.startingLevel
  )) {
    context.addIssue({
      code: "custom",
      message: "A locked difficulty must use the starting level as both bounds",
    });
  }
});

export const brainCoachAssignmentIntentSchema = z.object({
  schemaVersion: z.literal(BRAIN_COACH_ASSIGNMENT_SCHEMA_VERSION),
  taxonomyVersion: z.literal(BRAIN_COACH_TAXONOMY_VERSION),
  goal: goalSchema,
  themePriorities: themePrioritiesSchema,
  language: z.string().trim().regex(/^[a-z]{2}(?:-[A-Z]{2})?$/),
  modePolicy: z.enum(BRAIN_COACH_MODE_POLICIES),
  preferredMode: modeSchema.nullable().optional(),
  fallbackMode: modeSchema.nullable().optional(),
  activeFrom: dateSchema.nullable().optional(),
  activeUntil: dateSchema.nullable().optional(),
  cadence: z.object({
    sessionsPerWeek: z.number().int().min(1).max(7),
    preferredTime: z.string().trim().min(2).max(40),
    timezone: z.string().trim().min(1).max(80),
  }).strict(),
  session: z.object({
    targetMinutes: z.number().int().min(3).max(30),
    maxActivities: z.number().int().min(1).max(10),
  }).strict(),
  excludedActivityKeys: z.array(z.string().trim().regex(/^[a-z0-9][a-z0-9_-]{1,99}$/)).max(100),
  interaction: z.object({
    pace: z.enum(["normal", "slower", "very_slow"]),
    communicationStyle: z.enum(["standard", "simpler", "very_simple"]),
    variety: z.enum(["variety", "repeating"]),
  }).strict().optional(),
  difficulty: z.object({
    touch: difficultyPolicySchema.optional(),
    voice: difficultyPolicySchema.optional(),
  }).strict(),
  assessment: z.object({
    enabled: z.boolean(),
    cadenceWeeks: z.number().int().min(1).max(52).nullable(),
  }).strict().optional(),
  reporting: z.object({
    memberSummary: z.boolean(),
    staffSummary: z.boolean(),
  }).strict().optional(),
  paused: z.boolean(),
}).strict().superRefine((value, context) => {
  if (!Object.values(value.themePriorities).some((priority) => priority !== "off")) {
    context.addIssue({ code: "custom", path: ["themePriorities"], message: "Select at least one activity theme" });
  }

  const enabledModes: BrainCoachMode[] = value.modePolicy === "either"
    ? ["touch", "voice"]
    : [value.modePolicy];
  enabledModes.forEach((mode) => {
    if (!value.difficulty[mode]) {
      context.addIssue({ code: "custom", path: ["difficulty", mode], message: `Configure ${mode} difficulty` });
    }
  });

  if (value.modePolicy === "either") {
    if (!value.preferredMode || !value.fallbackMode) {
      context.addIssue({ code: "custom", path: ["modePolicy"], message: "Either mode requires a preferred mode and fallback" });
    } else if (value.preferredMode === value.fallbackMode) {
      context.addIssue({ code: "custom", path: ["fallbackMode"], message: "Fallback mode must differ from the preferred mode" });
    }
  } else {
    if (value.preferredMode && value.preferredMode !== value.modePolicy) {
      context.addIssue({ code: "custom", path: ["preferredMode"], message: "Preferred mode must match the enabled mode" });
    }
    if (value.fallbackMode) {
      context.addIssue({ code: "custom", path: ["fallbackMode"], message: "Fallback mode is available only when Either is enabled" });
    }
  }

  if (value.activeFrom && value.activeUntil && value.activeUntil < value.activeFrom) {
    context.addIssue({ code: "custom", path: ["activeUntil"], message: "End date must not precede the start date" });
  }
  if (value.assessment?.enabled && !value.assessment.cadenceWeeks) {
    context.addIssue({ code: "custom", path: ["assessment", "cadenceWeeks"], message: "Assessment cadence is required when assessments are enabled" });
  }
});

export type BrainCoachAssignmentIntent = z.infer<typeof brainCoachAssignmentIntentSchema>;

const OFF_PRIORITIES: BrainCoachAssignmentThemePriorities = {
  memory: "off",
  focus_attention: "off",
  language_verbal: "off",
  reasoning_problem_solving: "off",
  everyday_thinking: "off",
  orientation: "off",
};

const GOAL_THEME_PRIORITIES: Record<BrainCoachGoal, Partial<BrainCoachAssignmentThemePriorities>> = {
  general_stimulation: { memory: "standard", focus_attention: "standard", everyday_thinking: "standard" },
  memory_support: { memory: "high", everyday_thinking: "standard" },
  attention_support: { focus_attention: "high", reasoning_problem_solving: "standard", everyday_thinking: "standard" },
  language: { language_verbal: "high", memory: "standard" },
  mixed: {
    memory: "standard",
    focus_attention: "standard",
    language_verbal: "standard",
    reasoning_problem_solving: "standard",
    everyday_thinking: "standard",
  },
};

export function themePrioritiesForGoal(goal: BrainCoachGoal): BrainCoachAssignmentThemePriorities {
  return { ...OFF_PRIORITIES, ...GOAL_THEME_PRIORITIES[goal] };
}

export const BRAIN_COACH_THEME_AREAS: Record<BrainCoachTheme, readonly (typeof BRAIN_COACH_ENGINE_AREAS)[number][]> = {
  memory: ["memory"],
  focus_attention: ["focus"],
  language_verbal: ["words"],
  reasoning_problem_solving: ["thinking"],
  everyday_thinking: ["thinking", "focus"],
  orientation: [],
};

export const brainCoachEligibleActivitySchema = z.object({
  activityKey: z.string().trim().regex(/^[a-z0-9][a-z0-9_-]{1,99}$/),
  contentVersion: z.string().trim().min(1).max(80),
  area: z.enum(BRAIN_COACH_ENGINE_AREAS),
  mode: modeSchema,
  language: z.string().trim().min(1).max(35),
  level: z.number().int().min(1).max(5),
  releasedContentCount: z.number().int().min(0),
  releasedContentItemIds: z.array(z.string().uuid()).max(100).optional(),
  active: z.boolean(),
  released: z.boolean(),
}).strict();

export type BrainCoachEligibleActivity = z.infer<typeof brainCoachEligibleActivitySchema>;

export type BrainCoachAssignmentIssue = {
  severity: "warning" | "blocker";
  code: "theme_unavailable" | "ambiguous_release" | "small_activity_pool" | "mode_unavailable" | "fallback_only" | "inventory_unavailable" | "released_slot_unavailable";
  message: string;
  mode?: BrainCoachMode;
  theme?: BrainCoachTheme;
  activityKey?: string;
};

export type BrainCoachCompiledSlot = {
  kind: "activity";
  mode: BrainCoachMode;
  theme: BrainCoachTheme;
  activityKey: string;
  contentVersion: string;
  level: number;
  releasedContentCount: number;
  contentItemIds?: string[];
};

export type BrainCoachCompiledMode = {
  mode: BrainCoachMode;
  status: BrainCoachAssignmentStatus;
  targetMinutes: number;
  maxActivities: number;
  slots: BrainCoachCompiledSlot[];
  eligibleActivityCount: number;
  releasedContentCount: number;
  issues: BrainCoachAssignmentIssue[];
};

export type BrainCoachCompiledAssignment = {
  schemaVersion: typeof BRAIN_COACH_ASSIGNMENT_SCHEMA_VERSION;
  taxonomyVersion: typeof BRAIN_COACH_TAXONOMY_VERSION;
  status: BrainCoachAssignmentStatus;
  intent: BrainCoachAssignmentIntent;
  modes: Partial<Record<BrainCoachMode, BrainCoachCompiledMode>>;
  issues: BrainCoachAssignmentIssue[];
};

function languageMatches(candidate: string, requested: string) {
  const available = candidate.toLowerCase();
  const desired = requested.toLowerCase();
  return available === "*" || available === desired || available === desired.split("-")[0];
}

function statusFor(issues: BrainCoachAssignmentIssue[]): BrainCoachAssignmentStatus {
  if (issues.some((issue) => issue.severity === "blocker")) return "red";
  return issues.length > 0 ? "amber" : "green";
}

function compileMode(
  intent: BrainCoachAssignmentIntent,
  inventory: BrainCoachEligibleActivity[],
  mode: BrainCoachMode,
): BrainCoachCompiledMode {
  const issues: BrainCoachAssignmentIssue[] = [];
  const level = intent.difficulty[mode]!.startingLevel;
  const selectedThemes = BRAIN_COACH_THEMES.filter((theme) => intent.themePriorities[theme] !== "off");
  const eligible = inventory
    .filter((entry) => entry.active && entry.released && entry.releasedContentCount > 0)
    .filter((entry) => !intent.excludedActivityKeys.includes(entry.activityKey))
    .filter((entry) => entry.mode === mode && entry.level === level && languageMatches(entry.language, intent.language))
    .filter((entry) => selectedThemes.some((theme) => BRAIN_COACH_THEME_AREAS[theme].includes(entry.area)))
    .sort((a, b) => a.activityKey.localeCompare(b.activityKey) || a.contentVersion.localeCompare(b.contentVersion));

  const versionsByActivity = new Map<string, Set<string>>();
  eligible.forEach((entry) => {
    const versions = versionsByActivity.get(entry.activityKey) ?? new Set<string>();
    versions.add(entry.contentVersion);
    versionsByActivity.set(entry.activityKey, versions);
  });
  const ambiguous = new Set(
    [...versionsByActivity.entries()].filter(([, versions]) => versions.size > 1).map(([activityKey]) => activityKey),
  );
  ambiguous.forEach((activityKey) => issues.push({
    severity: "warning",
    code: "ambiguous_release",
    mode,
    activityKey,
    message: `${activityKey} has more than one eligible released version; no version was assumed`,
  }));

  const unique = new Map<string, BrainCoachEligibleActivity>();
  eligible.filter((entry) => !ambiguous.has(entry.activityKey)).forEach((entry) => {
    const key = `${entry.activityKey}:${entry.contentVersion}`;
    if (!unique.has(key)) unique.set(key, entry);
  });
  const pool = [...unique.values()];
  const byTheme = new Map<BrainCoachTheme, BrainCoachEligibleActivity[]>();
  selectedThemes.forEach((theme) => {
    const candidates = pool.filter((entry) => BRAIN_COACH_THEME_AREAS[theme].includes(entry.area));
    byTheme.set(theme, candidates);
    if (candidates.length === 0) {
      issues.push({
        severity: "warning",
        code: "theme_unavailable",
        mode,
        theme,
        message: `${theme} has no eligible ${mode} activity at this language and level`,
      });
    }
  });

  const high = selectedThemes.filter((theme) => intent.themePriorities[theme] === "high");
  const standard = selectedThemes.filter((theme) => intent.themePriorities[theme] === "standard");
  const weightedThemes = [...high, ...high, ...standard];
  const used = new Set<string>();
  const slots: BrainCoachCompiledSlot[] = [];
  let progressed = true;
  while (slots.length < intent.session.maxActivities && progressed) {
    progressed = false;
    for (const theme of weightedThemes) {
      if (slots.length >= intent.session.maxActivities) break;
      const candidate = byTheme.get(theme)?.find((entry) => !used.has(entry.activityKey));
      if (!candidate) continue;
      used.add(candidate.activityKey);
      slots.push({
        kind: "activity",
        mode,
        theme,
        activityKey: candidate.activityKey,
        contentVersion: candidate.contentVersion,
        level,
        releasedContentCount: candidate.releasedContentCount,
        ...(candidate.releasedContentItemIds?.length
          ? { contentItemIds: [...candidate.releasedContentItemIds] }
          : {}),
      });
      progressed = true;
    }
  }

  const selectedPool = pool.filter((entry) => selectedThemes.some((theme) => BRAIN_COACH_THEME_AREAS[theme].includes(entry.area)));
  if (slots.length === 0) {
    issues.push({
      severity: "blocker",
      code: "mode_unavailable",
      mode,
      message: `No valid ${mode} session can be assembled`,
    });
  } else if (slots.length < intent.session.maxActivities) {
    issues.push({
      severity: "warning",
      code: "small_activity_pool",
      mode,
      message: `${mode} can provide ${slots.length} of ${intent.session.maxActivities} requested activity slots`,
    });
  }

  return {
    mode,
    status: statusFor(issues),
    targetMinutes: intent.session.targetMinutes,
    maxActivities: intent.session.maxActivities,
    slots,
    eligibleActivityCount: new Set(selectedPool.map((entry) => entry.activityKey)).size,
    releasedContentCount: selectedPool.reduce((sum, entry) => sum + entry.releasedContentCount, 0),
    issues,
  };
}

export function compileBrainCoachAssignment(
  input: BrainCoachAssignmentIntent,
  inventoryInput: BrainCoachEligibleActivity[],
): BrainCoachCompiledAssignment {
  const intent = brainCoachAssignmentIntentSchema.parse(input);
  const inventory = z.array(brainCoachEligibleActivitySchema).parse(inventoryInput);
  const enabledModes: BrainCoachMode[] = intent.modePolicy === "either"
    ? ["touch", "voice"]
    : [intent.modePolicy];
  const modes: Partial<Record<BrainCoachMode, BrainCoachCompiledMode>> = {};
  enabledModes.forEach((mode) => { modes[mode] = compileMode(intent, inventory, mode); });

  const issues = enabledModes.flatMap((mode) => modes[mode]!.issues);
  const readyModes = enabledModes.filter((mode) => modes[mode]!.status !== "red");
  let status: BrainCoachAssignmentStatus;
  if (readyModes.length === 0) status = "red";
  else if (intent.modePolicy === "either" && readyModes.length === 1) {
    status = "amber";
    issues.push({
      severity: "warning",
      code: "fallback_only",
      mode: readyModes[0],
      message: `Only ${readyModes[0]} can currently deliver this assignment`,
    });
  } else status = enabledModes.some((mode) => modes[mode]!.status === "amber") ? "amber" : "green";

  return {
    schemaVersion: BRAIN_COACH_ASSIGNMENT_SCHEMA_VERSION,
    taxonomyVersion: BRAIN_COACH_TAXONOMY_VERSION,
    status,
    intent,
    modes,
    issues,
  };
}
