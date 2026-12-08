/**
 * The ratchet arithmetic for the Brain Coach content drift guard.
 *
 * Separated from `check-bc-content-drift.mjs` for one reason: that script needs
 * a database and therefore cannot run in CI, but this comparison is pure and
 * can. Keeping it here means the part of the guard most likely to be wrong —
 * whether a regression is actually detected — is covered by
 * `bcContentDrift.test.ts`, which runs in the `shared` vitest project with no
 * connection.
 *
 * Shape on both sides: { "<finding>": { "<activity_key>": <rows> } }
 */

/**
 * Keyed per (finding, activity), not on the totals.
 *
 * A total would let one activity clean up 100 rows while another gained 100
 * and report nothing. The guard has to be able to name the activity that got
 * worse, which is the same reason the typecheck ratchet is per-file.
 */
export function compareDrift(observed, baseline) {
  const regressions = [];
  const improvements = [];

  for (const [finding, activities] of Object.entries(observed)) {
    for (const [activity, count] of Object.entries(activities)) {
      const allowed = baseline[finding]?.[activity];
      if (allowed === undefined) {
        // A (finding, activity) pair absent from the baseline is new drift
        // even at one row — this is how a newly wired activity gets caught.
        regressions.push({
          finding,
          activity,
          count,
          allowed: 0,
          message: `${finding} / ${activity}: ${count} new (not in the baseline at all)`,
        });
      } else if (count > allowed) {
        regressions.push({
          finding,
          activity,
          count,
          allowed,
          message: `${finding} / ${activity}: ${count}, baseline ${allowed} (+${count - allowed})`,
        });
      } else if (count < allowed) {
        improvements.push({
          finding,
          activity,
          count,
          allowed,
          message: `${finding} / ${activity}: ${count}, baseline ${allowed} (−${allowed - count})`,
        });
      }
    }
  }

  // A pair in the baseline and no longer observed is resolved, not missing.
  for (const [finding, activities] of Object.entries(baseline)) {
    for (const [activity, count] of Object.entries(activities)) {
      if (observed[finding]?.[activity] === undefined) {
        improvements.push({
          finding,
          activity,
          count: 0,
          allowed: count,
          message: `${finding} / ${activity}: resolved (baseline ${count})`,
        });
      }
    }
  }

  return { regressions, improvements };
}

/** Rows per finding, largest first, plus the overall total. */
export function summariseDrift(observed) {
  const byFinding = Object.entries(observed)
    .map(([finding, activities]) => ({
      finding,
      rows: Object.values(activities).reduce((a, b) => a + b, 0),
    }))
    .sort((a, b) => b.rows - a.rows);

  return { byFinding, total: byFinding.reduce((sum, row) => sum + row.rows, 0) };
}

/** Query rows -> the nested shape above. */
export function groupDriftRows(rows) {
  const observed = {};
  for (const row of rows) {
    (observed[row.finding] ??= {})[row.activity_key] = Number(row.rows);
  }
  return observed;
}
