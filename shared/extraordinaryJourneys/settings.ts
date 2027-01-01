import { z } from "zod";

export const journeyLanguages = ["en", "fr", "es", "de", "pt"] as const;
export const journeyAdventures = ["past", "people", "world", "wonders", "surprise"] as const;
export const journeyTopics = ["war", "illness", "death", "religion", "politics"] as const;
export const journeyOutcomes = ["completed", "paused", "declined", "not_started", "unknown"] as const;

export const journeyDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
});

export const journeySettings = z.object({
  mode_policy: z.literal("voice"),
  start_channel: z.literal("app"),
  language: z.enum(journeyLanguages),
  adventure: z.enum(journeyAdventures),
  first_journey: z.string().regex(/^[a-z0-9_-]{1,80}$/).nullable(),
  avoid_topics: z.array(z.enum(journeyTopics)).max(journeyTopics.length)
    .refine((topics) => new Set(topics).size === topics.length),
  detail_level: z.enum(["light", "rich"]),
  playful_questions: z.boolean(),
  schedule: z.object({
    kind: z.literal("on_demand"),
    start_date: journeyDate.nullable(),
    end_date: journeyDate.nullable(),
  }).strict(),
}).strict().superRefine(({ adventure, first_journey, schedule }, context) => {
  if ((adventure === "surprise") !== (first_journey === null)) {
    context.addIssue({ code: "custom", path: ["first_journey"], message: "Choose a first journey" });
  }
  if (schedule.start_date && schedule.end_date && schedule.start_date > schedule.end_date) {
    context.addIssue({ code: "custom", path: ["schedule", "end_date"], message: "End date precedes start date" });
  }
});

export type JourneySettings = z.infer<typeof journeySettings>;
export type JourneyOutcome = typeof journeyOutcomes[number];
export type JourneyLabels = Partial<Record<"fr" | "es" | "de" | "pt" | "it", string>>;
export type JourneyChoice = { key: string; adventure: string; title: string; labels?: JourneyLabels };
export type JourneyState = {
  enabled: true;
  settings: JourneySettings | null;
  choices: JourneyChoice[];
  nextDestination: string | null;
  lastResult: { status: JourneyOutcome; durationSeconds: number } | null;
};

export function defaultJourneySettings(language?: string): JourneySettings {
  return {
    mode_policy: "voice", start_channel: "app",
    language: journeyLanguages.find((entry) => entry === language) ?? "en",
    adventure: "surprise", first_journey: null, avoid_topics: [], detail_level: "light",
    playful_questions: true, schedule: { kind: "on_demand", start_date: null, end_date: null },
  };
}

export function journeyDateEligible(schedule: JourneySettings["schedule"], today: string) {
  return (!schedule.start_date || today >= schedule.start_date) &&
    (!schedule.end_date || today <= schedule.end_date);
}
