import { describe, expect, it } from "vitest";
import { caregiverConsentAllows } from "./dailyCheckinMonitor.js";

/**
 * Caregiver alerts need consent, and silence is not consent.
 *
 * THE BUG
 *
 * `caregiverConsentAllows` ended in `return true`, so a member with no
 * recorded preference had their caregiver alerted by default. That was not a
 * rare path: there is no `user_care_preferences` table in the database at all,
 * so NO member has an explicit preference and every one of them fell into that
 * branch. Four caregiver alerts have already gone out.
 *
 * Found while working out what should act on a positive PHQ-2 mood screen.
 * Wiring that flag onto this gate as it stood would have disclosed a
 * mental-health signal to a family member who had never been asked.
 *
 * NOT ROUTED THROUGH `healthEscalationPolicy` ON PURPOSE. That module is bound
 * to the `health.preventive_check.caregiver_operator_escalation` purpose and is
 * disabled unless its env flag is set, so a daily-check-in alert sent through
 * it would be switched off entirely and carried under the wrong purpose — it
 * has a `wrong_purpose` reason code for precisely that case.
 *
 * The cost is stated rather than hidden: until consent is captured, a member
 * who misses their check-ins gets no caregiver alert. That is the safer of the
 * two failure modes for a disclosure, and capturing consent is what re-opens
 * it.
 */

const allows = caregiverConsentAllows;

describe("caregiver consent gate", () => {
  it("refuses when nothing has been recorded", () => {
    // The regression. Every one of these was an alert before the fix.
    expect(allows(undefined), "undefined consent allowed an alert").toBe(false);
    expect(allows(null), "null consent allowed an alert").toBe(false);
    expect(allows({}), "an empty consent object allowed an alert").toBe(false);
    expect(allows({ marketing_emails: true }), "an unrelated flag allowed an alert").toBe(false);
    expect(allows("not an object"), "a malformed value allowed an alert").toBe(false);
  });

  it("allows only on an explicit yes", () => {
    expect(allows({ caregiver_safety_alerts: true })).toBe(true);
    expect(allows({ caregiver_health_alerts: true })).toBe(true);
    expect(allows({ caregiver_full_access: true })).toBe(true);
    expect(allows({ caregiver: { safety_alerts: true } })).toBe(true);
    expect(allows({ careteam: { caregiver_health_alerts: true } })).toBe(true);
    expect(allows({ communication_preferences: { caregiver_alerts: true } })).toBe(true);
    // The shape this repo's own idempotency fixture uses. The gate did not
    // recognise it, so that grant was honoured only by the permissive default
    // — with the default closed, missing it would deny a real yes.
    expect(allows({ caregiver_alerts: true, safety_alerts: true }), "the fixture's own consent shape was not read").toBe(true);
    expect(allows({ caregiver_alerts: true })).toBe(true);
    expect(allows({ safety_alerts: true })).toBe(true);
  });

  it("keeps honouring an explicit no", () => {
    // Behaviourally true, but note what this CANNOT prove: now that the
    // default is closed, the explicit-`false` branch in the gate is redundant
    // — deleting it leaves every test here green, because both paths return
    // false. It is kept because it states the intent and would still deny if
    // anyone flipped the default back, not because a test holds it in place.
    expect(allows({ caregiver_safety_alerts: false })).toBe(false);
    expect(allows({ caregiver: { safety_alerts: false } })).toBe(false);
  });

  it("lets a yes anywhere win over a no, as it always did", () => {
    // Unchanged behaviour, asserted so the fix cannot be read as tightening
    // more than it does: one affirmative grant is still a grant.
    expect(allows({ caregiver_safety_alerts: false, caregiver_full_access: true })).toBe(true);
  });

  it("treats a non-boolean as no answer at all", () => {
    // "true" the string, or 1, is not a recorded yes. Before the fix these
    // reached the default and were allowed either way, so the distinction was
    // invisible; now it has to be deliberate.
    expect(allows({ caregiver_safety_alerts: "true" }), "a string was taken for consent").toBe(false);
    expect(allows({ caregiver_safety_alerts: 1 }), "a number was taken for consent").toBe(false);
  });
});
