import { describe, expect, it } from "vitest";
import { ADVISOR_TOPICS, advisorCostSchema, advisorSettingsSchema, compareAdvisorCosts, defaultAdvisorSettings } from "./personalAdvisor";

const settings = (change = {}) => advisorSettingsSchema.safeParse({ ...defaultAdvisorSettings("es"), ...change });
const option = { label: "A", one_off_cents: 0, regular_cents: 0, period: "month" as const };

describe("Personal Advisor settings", () => {
  it("starts with every topic, no country and nothing remembered", () => {
    expect(settings().data).toEqual({ topics: [...ADVISOR_TOPICS], language: "es", country: "", remember: false, budget: "", priorities: [], practicalNeeds: "" });
    expect(defaultAdvisorSettings("it").language).toBe("en");
  });
  it("accepts preferences only when the person agreed", () => {
    for (const change of [{ budget: "50 €" }, { priorities: ["price"] }, { practicalNeeds: "Step-free access" }]) {
      expect(settings(change).success).toBe(false);
      expect(settings({ ...change, remember: true }).success).toBe(true);
    }
  });
  it("refuses contact and account numbers, unknown values and unknown fields", () => {
    for (const change of [
      { remember: true, budget: "600 123 456" }, { remember: true, practicalNeeds: "ana@example.test" }, { topics: [] }, { topics: ["gambling"] },
      { country: "GB" }, { language: "it" }, { budget: "x".repeat(61), remember: true }, { profileId: "someone" },
    ]) expect(settings(change).success).toBe(false);
    expect(settings({ remember: true, budget: "1 500 - 2 000 €" }).success).toBe(true);
  });
});

describe("cost comparison", () => {
  it("includes the price after an introductory offer, fees and running costs", () => {
    const { options } = compareAdvisorCosts(advisorCostSchema.parse({
      horizon_months: 24,
      options: [
        { label: "Low start", one_off_cents: 5000, regular_cents: 4000, period: "month", intro_cents: 2000, intro_months: 6 },
        { label: "Steady", one_off_cents: 0, regular_cents: 3500, period: "month", yearly_running_cents: 600, refundable_cents: 10000 },
      ],
    }));
    expect(options[0]).toMatchObject({ total_cents: 5000 + 6 * 2000 + 18 * 4000, price_after_intro_cents: 4000, difference_to_lowest_cents: 3800 });
    expect(options[1]).toMatchObject({ total_cents: 24 * 3500 + 1200, refundable_cents: 10000, price_after_intro_cents: null, difference_to_lowest_cents: 0 });
  });
  it("counts a yearly bill that starts inside the period in full", () => {
    expect(compareAdvisorCosts({ horizon_months: 13, options: [{ ...option, regular_cents: 100, period: "year" }] }).options[0].total_cents).toBe(200);
  });
  it("refuses incomplete, fractional or oversized figures", () => {
    const valid = (change: object, horizon = 12) => advisorCostSchema.safeParse({ horizon_months: horizon, options: [{ ...option, ...change }] }).success;
    expect(valid({})).toBe(true);
    for (const change of [{ regular_cents: 1.5 }, { regular_cents: -1 }, { intro_cents: 1 }, { intro_months: 3 }, { period: "quarter", intro_cents: 1, intro_months: 2 }, { regular_cents: 2e9 }])
      expect(valid(change)).toBe(false);
    expect(valid({}, 121)).toBe(false);
    expect(advisorCostSchema.safeParse({ horizon_months: 12, options: [option, option, option, option] }).success).toBe(false);
  });
});
