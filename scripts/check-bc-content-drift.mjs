#!/usr/bin/env node
/**
 * Fails when the Brain Coach content bank gains drift.
 *
 * WHAT DRIFT IS HERE
 *
 * Touch items live natively in `public.bc_content_items`. Voice items are
 * authored in `bc_editorial.voice_practice_items` and mirrored into the same
 * table as pointer rows keyed by `payload.editorial_item_id`. Nothing
 * reconciled the two sides, so a pointer could keep claiming a level, language
 * or version its editorial row no longer holds. 370 active story recall
 * pointers had done exactly that, and it was found by hand twice before
 * migration 0130 turned it into `public.bc_content_drift`.
 *
 * A view nobody runs is a document. This runs it.
 *
 * RATCHET, NOT A GATE ON THE EXISTING 370
 *
 * `bc-content-drift-baseline.json` records the drift that already exists. A
 * finding may not rise above its baseline, and a (finding, activity) pair
 * absent from the baseline may not appear at all. Reductions are reported and
 * never fail. The arithmetic lives in `bcContentDrift.mjs`, which is pure and
 * tested; this file is the database half.
 *
 * IT DOES NOT RUN IN CI, AND IT MUST NOT PRETEND TO
 *
 * CI has no database — that is what the ~42 `127.0.0.1:1` placeholder test
 * failures are. A check of live content rows cannot run there: against an
 * empty disposable Postgres every view returns zero rows and the guard would
 * pass without having checked anything. That is the precise failure this repo
 * has shipped three times (#1334 the content gate blind to YAML, #1335 the
 * typecheck ratchet failing open, #1336 the contract test passing with its own
 * regression), so this exits NON-ZERO when no database is configured rather
 * than passing.
 *
 * Run before a release, or after a migration that touches the bank:
 *   npm run check:bc-drift
 *   npm run check:bc-drift -- --detail    # list the drifted rows
 *   npm run check:bc-drift -- --update    # record a genuine reduction
 *
 * Needs DATABASE_URL set to the Supabase pooler URL — copy .env.example to
 * .env, as server/db.ts says in its own startup error.
 */

// First, and before any env var is read. `npm run check:bc-drift` invokes
// plain `node`, which does not read `.env` — so without this the script told
// you to put DATABASE_URL in `.env` (as server/db.ts does) and then always
// answered "no database configured", making the guard impossible to run by its
// own documented setup. Every other database script here does the same
// (scripts/db-audit.mjs line 1). Found by Codex on #1363.
import "dotenv/config";

import { readFileSync, writeFileSync } from "node:fs";
import pg from "pg";
import { compareDrift, groupDriftRows, summariseDrift } from "./bcContentDrift.mjs";

const BASELINE = new URL("../bc-content-drift-baseline.json", import.meta.url);
const update = process.argv.includes("--update");
const detail = process.argv.includes("--detail");

// The same order server/db.ts accepts, so this agrees with the app about what
// "configured" means rather than inventing its own rule.
const connectionString =
  process.env.DATABASE_URL ||
  process.env.POSTGRES_URL ||
  process.env.POSTGRES_PRISMA_URL ||
  process.env.POSTGRES_URL_NON_POOLING;

if (!connectionString) {
  console.error("✗ bc-content-drift: no database configured.");
  console.error("");
  console.error("  Not passing without checking. This reads live content rows, so there is");
  console.error("  nothing to compare and no way to tell a clean bank from an unreachable one.");
  console.error("");
  console.error("  Set DATABASE_URL to the Supabase pooler URL (copy .env.example to .env).");
  console.error("  Expect it to be unset in CI — run this on demand.");
  process.exit(1);
}

function readBaseline() {
  try {
    return JSON.parse(readFileSync(BASELINE, "utf8")).findings ?? {};
  } catch (error) {
    if (update) return {};
    console.error(`✗ bc-content-drift: cannot read the baseline: ${error.message}`);
    console.error("  Run with --update to record the current state as the baseline.");
    process.exit(1);
  }
}

const client = new pg.Client({ connectionString });
let rows = [];
let detailRows = [];
try {
  await client.connect();

  // Fail loudly if 0130 has not been applied. Without this the query throws a
  // bare "relation does not exist" and the reason is unobvious.
  const present = await client.query(
    "select 1 from pg_views where schemaname='public' and viewname='bc_content_drift'",
  );
  if (present.rowCount === 0) {
    console.error("✗ bc-content-drift: public.bc_content_drift does not exist.");
    console.error("  Apply migration 0130_bc_content_drift_report.sql first.");
    process.exit(1);
  }

  rows = (
    await client.query(
      "select finding, activity_key, count(*)::int as rows from public.bc_content_drift group by finding, activity_key",
    )
  ).rows;

  if (detail) {
    detailRows = (
      await client.query(
        "select finding, activity_key, language, level, editorial_version, note" +
          " from public.bc_content_drift order by finding, activity_key, language, level limit 500",
      )
    ).rows;
  }
} catch (error) {
  console.error(`✗ bc-content-drift: query failed: ${error.message}`);
  process.exit(1);
} finally {
  await client.end().catch(() => {});
}

const observed = groupDriftRows(rows);
const { byFinding, total } = summariseDrift(observed);

if (update) {
  writeFileSync(
    BASELINE,
    `${JSON.stringify(
      {
        recorded: new Date().toISOString().slice(0, 10),
        total,
        note:
          "Drift that already existed when the ratchet was added. Debt that predates the check, " +
          "not debt added after it. Lower it to record a genuine reduction; raising it to turn a " +
          "red run green defeats the check.",
        findings: observed,
      },
      null,
      2,
    )}\n`,
  );
  console.log(
    `✓ bc-content-drift: baseline rewritten — ${total} rows across ${rows.length} (finding, activity) pairs.`,
  );
  process.exit(0);
}

const { regressions, improvements } = compareDrift(observed, readBaseline());

console.log("Brain Coach content bank — drift report");
console.log("");
for (const row of byFinding) {
  console.log(`  ${String(row.rows).padStart(5)}  ${row.finding}`);
}
console.log(`  ${String(total).padStart(5)}  total`);
console.log("");
console.log("  416 findings represent 208 known Story Recall pointers: every pointer is counted");
console.log("  once as alignment_gap and once as superseded_no_replacement. Retiring them would");
console.log("  remove content that exists nowhere else. The Voice reader refuses those pointers");
console.log("  because it joins on engine_level = level. The remaining finding is Breath Garden's");
console.log("  expected active_activity_no_content signature: it is procedural by design.");

if (detail) {
  console.log("");
  for (const row of detailRows) {
    console.log(
      `  ${row.finding}  ${row.activity_key}  ${row.language ?? "-"}  L${row.level ?? "-"}` +
        `  ${row.editorial_version ?? "-"}  ${row.note ?? ""}`,
    );
  }
  if (detailRows.length === 500) console.log("  … truncated at 500 rows");
}

if (improvements.length) {
  console.log("");
  console.log("Improved since the baseline:");
  for (const row of improvements) console.log(`  − ${row.message}`);
  console.log("");
  console.log("  Record it: npm run check:bc-drift -- --update");
}

if (regressions.length) {
  console.log("");
  console.error("✗ New drift, above the recorded baseline:");
  for (const row of regressions) console.error(`  + ${row.message}`);
  console.error("");
  console.error("  A pointer row claims a level, language or version its editorial row does not");
  console.error("  hold, or an activity's declared scorer disagrees with its content. Fix the");
  console.error("  pointer or the content — do not raise the baseline to get this green.");
  process.exit(1);
}

console.log("");
console.log("✓ No new drift above the baseline.");
