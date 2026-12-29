import { z } from "zod";

// Personal Advisor: one contract for the B2C page, the B2B bridge and the voice tools.
// Topic, country and priority keys match the B2B console module (OS-final `lib/personal-advisor-plan.mjs`).
export const ADVISOR_TOPICS = ["purchases", "bills", "care", "home_services", "letters", "benefits", "travel"] as const;
export const ADVISOR_COUNTRIES = ["", "ES", "FR", "DE", "PT"] as const; // "" = not confirmed: VYVA asks
export const ADVISOR_PRIORITIES = ["price", "quality", "ease_of_use", "accessibility", "distance", "after_sales"] as const;
export const ADVISOR_LANGUAGES = ["es", "en", "fr", "de", "pt"] as const;
export const ADVISOR_CATEGORIES = [
  "housing", "home_care", "product", "subscription_or_service", "travel", "legal_or_administrative", "scam_prevention", "other",
] as const;
export const ADVISOR_BUDGET_MAX = 60;
export const ADVISOR_NEEDS_MAX = 200;

export type AdvisorTopic = (typeof ADVISOR_TOPICS)[number];
export type AdvisorPriority = (typeof ADVISOR_PRIORITIES)[number];
export type AdvisorLanguage = (typeof ADVISOR_LANGUAGES)[number];
export type AdvisorCategory = (typeof ADVISOR_CATEGORIES)[number];

/** Contact details and account, card or identity numbers have no place in a saved preference. */
export const hasPersonalNumber = (text: string) => /\S+@\S+\.\S+/u.test(text) || /\d(?:[\s().\-/]{0,2}\d){6,}/u.test(text);
const preferenceText = (max: number) =>
  z.string().trim().max(max).refine((text) => !hasPersonalNumber(text), "personal_number");
const unique = <T,>(values: T[]) => [...new Set(values)];

export const advisorSettingsSchema = z.object({
  topics: z.array(z.enum(ADVISOR_TOPICS)).min(1).transform(unique),
  language: z.enum(ADVISOR_LANGUAGES),
  country: z.enum(ADVISOR_COUNTRIES),
  remember: z.boolean(),
  budget: preferenceText(ADVISOR_BUDGET_MAX),
  priorities: z.array(z.enum(ADVISOR_PRIORITIES)).transform(unique),
  practicalNeeds: preferenceText(ADVISOR_NEEDS_MAX),
}).strict().refine(
  (value) => value.remember || (!value.budget && !value.priorities.length && !value.practicalNeeds),
  "consent_required",
);
export type AdvisorSettings = z.infer<typeof advisorSettingsSchema>;

export function defaultAdvisorSettings(language: string): AdvisorSettings {
  return {
    topics: [...ADVISOR_TOPICS],
    language: (ADVISOR_LANGUAGES as readonly string[]).includes(language) ? language as AdvisorLanguage : "en",
    country: "", remember: false, budget: "", priorities: [], practicalNeeds: "",
  };
}

const MONTHS = { month: 1, quarter: 3, year: 12 } as const;
const cents = z.number().int().min(0).max(1_000_000_000);
const costOptionSchema = z.object({
  label: z.string().trim().min(1).max(80),
  one_off_cents: cents,
  regular_cents: cents,
  period: z.enum(["month", "quarter", "year"]),
  intro_cents: cents.optional(),
  intro_months: z.number().int().min(1).max(120).optional(),
  yearly_running_cents: cents.optional(),
  refundable_cents: cents.optional(),
}).strict()
  .refine((option) => (option.intro_cents === undefined) === (option.intro_months === undefined), "intro_incomplete")
  .refine((option) => !option.intro_months || option.intro_months % MONTHS[option.period] === 0, "intro_part_period");
export const advisorCostSchema = z.object({
  horizon_months: z.number().int().min(1).max(120),
  options: z.array(costOptionSchema).min(1).max(3),
}).strict();
export type AdvisorCostInput = z.infer<typeof advisorCostSchema>;

/** Total cost over one common period. Billing periods that start inside it count in full, as they are billed. */
export function compareAdvisorCosts({ horizon_months: horizon, options }: AdvisorCostInput) {
  const lines = options.map((option) => {
    const step = MONTHS[option.period];
    const periods = Math.ceil(horizon / step);
    const introPeriods = option.intro_months ? Math.min(periods, option.intro_months / step) : 0;
    const recurring = introPeriods * (option.intro_cents ?? 0) + (periods - introPeriods) * option.regular_cents;
    const running = Math.round(((option.yearly_running_cents ?? 0) * horizon) / 12);
    const total = option.one_off_cents + recurring + running;
    return {
      label: option.label,
      total_cents: total,
      average_per_month_cents: Math.round(total / horizon),
      breakdown: { one_off_cents: option.one_off_cents, recurring_cents: recurring, running_cents: running },
      refundable_cents: option.refundable_cents ?? 0,
      price_after_intro_cents: option.intro_months && introPeriods < periods ? option.regular_cents : null,
      intro_ends_after_months: option.intro_months ?? null,
    };
  });
  const lowest = Math.min(...lines.map((line) => line.total_cents));
  return {
    horizon_months: horizon,
    currency: "EUR" as const,
    options: lines.map((line) => ({ ...line, difference_to_lowest_cents: line.total_cents - lowest })),
  };
}
export type AdvisorCalculation = ReturnType<typeof compareAdvisorCosts>;

export type AdvisorComparison = {
  id: string;
  title: string;
  category: AdvisorCategory;
  createdAt: string;
  content: { calculation: AdvisorCalculation; priorities: string[]; questions: string[] };
};
export type AdvisorOverview =
  | { enabled: false }
  | { enabled: true; canStart: boolean; settings: AdvisorSettings; comparisons: AdvisorComparison[] };
export type AdvisorSessionStart = {
  session_id: string;
  signed_url: string;
  dynamic_variables: Record<string, string>;
  conversation_config_override: { agent: { language: AdvisorLanguage } };
  expires_at: string;
};
