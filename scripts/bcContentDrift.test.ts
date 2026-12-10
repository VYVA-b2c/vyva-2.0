import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
// @ts-expect-error — plain .mjs module, no type declarations.
import { compareDrift, groupDriftRows, summariseDrift } from "./bcContentDrift.mjs";

/**
 * The ratchet arithmetic for `check-bc-content-drift.mjs`.
 *
 * That script needs a database and so cannot run in CI, which leaves its most
 * failure-prone part — whether a regression is actually detected — unproven.
 * This covers that part with no connection, and runs in the `shared` vitest
 * project because the config includes `scripts/**\/*.test.ts`.
 *
 * Three checks shipped in a row in this repo claiming coverage they did not
 * have, all three verified by running them and seeing green. So each
 * expectation below was written against a deliberately broken comparison
 * first: changing `count > allowed` to `count >= allowed` makes the
 * at-baseline case fail; changing it to `count > allowed + 1000` makes the
 * worsened case fail; deleting the `allowed === undefined` branch makes the
 * new-activity case fail; deleting the resolved-pairs loop makes the last one
 * fail.
 */

const baseline = {
  alignment_gap: { immediate_story_recall: 370 },
  scorer_contract_mismatch: { word_order: 30, opposites: 18 },
};

describe("content drift ratchet", () => {
  it("passes when the bank sits exactly at its baseline", () => {
    // The whole point of a baseline: the known 370 must not fail the build.
    const { regressions, improvements } = compareDrift(baseline, baseline);
    expect(regressions).toEqual([]);
    expect(improvements).toEqual([]);
  });

  it("fails when one activity worsens, even while another improves", () => {
    // The reason this is keyed per (finding, activity) and not on the totals.
    // Both sides move by 40, so every total is unchanged.
    const { regressions, improvements } = compareDrift(
      {
        alignment_gap: { immediate_story_recall: 330 },
        scorer_contract_mismatch: { word_order: 70, opposites: 18 },
      },
      baseline,
    );

    expect(regressions.map((row: { activity: string }) => row.activity)).toEqual(["word_order"]);
    expect(regressions[0].message).toContain("+40");
    expect(improvements.map((row: { activity: string }) => row.activity)).toEqual([
      "immediate_story_recall",
    ]);
  });

  it("fails on a single drifted row in an activity the baseline does not mention", () => {
    // A newly wired activity is the case the baseline cannot anticipate, so an
    // unknown pair is a regression at one row rather than measured against 0.
    const { regressions } = compareDrift(
      { ...baseline, alignment_gap: { immediate_story_recall: 370, face_name_match: 1 } },
      baseline,
    );

    expect(regressions).toHaveLength(1);
    expect(regressions[0]).toMatchObject({ activity: "face_name_match", count: 1 });
    expect(regressions[0].message).toContain("not in the baseline at all");
  });

  it("reports a resolved pair as an improvement rather than losing it", () => {
    // Absent from the observed side means fixed. Skipping this loop would make
    // a full clean-up invisible and leave the baseline permanently inflated.
    const { regressions, improvements } = compareDrift(
      { alignment_gap: { immediate_story_recall: 370 }, scorer_contract_mismatch: { word_order: 30 } },
      baseline,
    );

    expect(regressions).toEqual([]);
    expect(improvements).toHaveLength(1);
    expect(improvements[0]).toMatchObject({ activity: "opposites", count: 0, allowed: 18 });
    expect(improvements[0].message).toContain("resolved");
  });

  it("groups query rows and totals them per finding", () => {
    const observed = groupDriftRows([
      { finding: "alignment_gap", activity_key: "immediate_story_recall", rows: "370" },
      { finding: "scorer_contract_mismatch", activity_key: "word_order", rows: 30 },
      { finding: "scorer_contract_mismatch", activity_key: "opposites", rows: 18 },
    ]);

    // `count(*)` comes back as a string from some drivers; the cast must happen
    // here or 30 + 18 becomes "3018" and the ratchet compares nonsense.
    expect(observed).toEqual(baseline);

    const { byFinding, total } = summariseDrift(observed);
    expect(total).toBe(418);
    expect(byFinding[0]).toEqual({ finding: "alignment_gap", rows: 370 });
  });

  it("keeps the committed baseline in step with what the database holds", () => {
    // If someone edits the baseline by hand to clear a red run, this is what
    // notices. The numbers are verified against vyva-b2c-v2; a genuine
    // reduction updates both this and the file, together.
    //
    // Updated twice, both genuine reductions, both recorded the same way: the
    // resolved finding is REMOVED rather than set to 0, because an absent key
    // means any appearance at all is a regression and cannot quietly come
    // back.
    //
    //   * 819 -> 495 by migration 0132, which retired the 162 superseded
    //     pointers that had levelled replacements. `alignment_gap` fell by
    //     exactly the same 162, because each of those rows was counted in both
    //     findings. 370 - 162 = 208.
    //   * 495 -> 417 on 10 Dec, because migration 0136 corrected the three
    //     stale `scoring_type` declarations and `scorer_contract_mismatch` is
    //     now empty. The baseline kept allowing 78 of them for two days after
    //     0136 landed — that gap is the reason this assertion is written out
    //     by hand rather than generated from the file.
    const committed = JSON.parse(
      readFileSync(new URL("../bc-content-drift-baseline.json", import.meta.url), "utf8"),
    );

    expect(committed.findings).toEqual({
      superseded_no_replacement: { immediate_story_recall: 208 },
      alignment_gap: { immediate_story_recall: 208 },
      active_activity_no_content: { breath_garden: 1 },
    });
    expect(committed.total).toBe(417);

    // Each retired finding must be gone, not zeroed.
    expect(committed.findings).not.toHaveProperty("superseded_with_replacement");
    expect(committed.findings).not.toHaveProperty("scorer_contract_mismatch");
    // And `missing_editorial_source` stays absent for the same reason (0131).
    expect(committed.findings).not.toHaveProperty("missing_editorial_source");

    // The stated total is the sum of the parts, so a hand-edited count shows up.
    const summed = Object.values(committed.findings as Record<string, Record<string, number>>)
      .flatMap((byActivity) => Object.values(byActivity))
      .reduce((a, b) => a + b, 0);
    expect(summed).toBe(committed.total);
  });
});
