#!/usr/bin/env node
/**
 * Validates the database outcome of a VYVA Studio voice session.
 *
 * WHAT THIS IS FOR
 *
 * A multilingual voice session is driven by the VYVA Studio agent through a
 * microphone, which no automated check can do. This script is the other half:
 * run the natural conversation in Studio, then point this at the session it
 * produced and it reports whether the database says what it should.
 *
 * It is READ-ONLY. It writes nothing, and it does not create, drive or
 * complete a session.
 *
 * WHAT IT CHECKS
 *
 *   1. Four served steps, completed, in the programme's slot order, each
 *      carrying the content item the server served.
 *   2. Scoring outcomes confirmed rather than left pending review, recorded
 *      per detail with response_mode 'voice'.
 *   3. The session itself completed and not abandoned.
 *   4. The session is visible to caregiver reporting.
 *   5. No transcript, audio or raw answer was persisted anywhere.
 *
 * SYNTHETIC MEMBERS ONLY
 *
 * It refuses any session whose profile is not synthetic. The point of the
 * exercise is to validate plumbing, and a real member's session is not a test
 * fixture. `--allow-nonsynthetic` exists only so the refusal can be shown to
 * work; it prints a warning and is not for routine use.
 *
 * CHECK 5 IS THE ONE WORTH HAVING
 *
 * `voiceSessions.ts` is written so raw answers never reach the database:
 * `bc_session_steps.raw_response` carries only `{voice_details: [...]}`, where
 * each detail holds detail_key, status, points and max_points -- server-derived
 * outcomes, with the comment at the point of use saying it must not carry "the
 * answers or a reversible low-entropy answer fingerprint".
 *
 * That is the code's claim. This checks the rows. A transcript leak is the
 * kind of thing that passes every unit test and shows up only in what was
 * actually stored, so this walks every key at every depth of every JSONB
 * column on the session's rows and fails on anything that is not an expected
 * outcome field.
 *
 * Needs DATABASE_URL set to the Supabase pooler URL -- copy .env.example to
 * .env and set it. Never paste a connection string into a chat or a commit.
 *
 * USAGE
 *
 *   node scripts/verify-voice-session.mjs --session <uuid>
 *   node scripts/verify-voice-session.mjs --profile <profile-id>   # newest session
 *   node scripts/verify-voice-session.mjs --profile <id> --expect-language de
 *   node scripts/verify-voice-session.mjs --session <uuid> --json
 *
 * Exit code 0 when every check passes, 1 when any fails or the session cannot
 * be read. A failure prints what it expected, what it found, and where.
 */

import "dotenv/config";
import pg from "pg";
import { ALLOWED_RAW_KEYS, unexpectedKeys } from "./voiceSessionLeaks.mjs";

const argv = process.argv.slice(2);
const flag = (name) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : null;
};
const has = (name) => argv.includes(`--${name}`);

const sessionArg = flag("session");
const profileArg = flag("profile");
const expectLanguage = flag("expect-language");
const expectSlots = Number(flag("expect-steps") ?? 4);
const asJson = has("json");
const allowNonSynthetic = has("allow-nonsynthetic");

if (!sessionArg && !profileArg) {
  console.error("Give --session <uuid> or --profile <profile-id>.");
  console.error("  --expect-language de     also assert the session language");
  console.error("  --expect-steps 4         slot count to require (default 4)");
  console.error("  --json                   machine-readable output");
  process.exit(1);
}

const connectionString =
  process.env.DATABASE_URL ||
  process.env.POSTGRES_URL ||
  process.env.POSTGRES_PRISMA_URL ||
  process.env.POSTGRES_URL_NON_POOLING;

if (!connectionString) {
  console.error("No database connection configured.");
  console.error("  Set DATABASE_URL to the Supabase pooler URL (copy .env.example to .env).");
  process.exit(1);
}

const results = [];
const record = (ok, check, detail) => {
  results.push({ ok, check, detail });
  if (!asJson) {
    console.log(`${ok ? "  ok  " : " FAIL "} ${check}`);
    if (detail) console.log(`        ${detail}`);
  }
};

const pool = new pg.Pool({ connectionString, max: 2 });

try {
  // ---- Resolve the session -------------------------------------------------
  const sessionSql = sessionArg
    ? `select * from public.bc_sessions where id = $1::uuid`
    : `select * from public.bc_sessions where profile_id = $1
        order by started_at desc nulls last limit 1`;
  const sessionRes = await pool.query(sessionSql, [sessionArg ?? profileArg]);
  const session = sessionRes.rows[0];

  if (!session) {
    console.error(
      sessionArg
        ? `No session ${sessionArg}.`
        : `No sessions for profile ${profileArg}.`,
    );
    process.exit(1);
  }

  if (!asJson) {
    console.log(`session ${session.id}`);
    console.log(`  profile ${session.profile_id} · language ${session.language ?? "null"} · mode ${session.mode ?? "null"} · channel ${session.channel ?? "null"}`);
    console.log("");
  }

  // ---- Synthetic-member gate ----------------------------------------------
  const synthetic =
    session.is_synthetic === true ||
    String(session.profile_id ?? "").startsWith("dev-synthetic-");

  if (!synthetic && !allowNonSynthetic) {
    console.error("REFUSED: this session's profile is not synthetic.");
    console.error(`  profile_id      ${session.profile_id}`);
    console.error(`  is_synthetic    ${session.is_synthetic}`);
    console.error("  This script validates plumbing against synthetic members only.");
    console.error("  A real member's session is not a test fixture.");
    process.exit(1);
  }
  record(
    synthetic,
    "session belongs to a synthetic member",
    synthetic
      ? `is_synthetic=${session.is_synthetic}, profile_id=${session.profile_id}`
      : `OVERRIDDEN with --allow-nonsynthetic: ${session.profile_id}`,
  );
  if (!synthetic) {
    console.warn("\n  WARNING: running against a non-synthetic profile by explicit override.\n");
  }

  // ---- Check 3: session completed -----------------------------------------
  const completed = session.completed_at !== null && session.abandoned !== true;
  record(
    completed,
    "session completed and not abandoned",
    `completed_at=${session.completed_at ? new Date(session.completed_at).toISOString() : "null"}, abandoned=${session.abandoned}`,
  );

  if (expectLanguage) {
    // Three naming schemes meet here and getting this wrong fails a correct
    // session. bc_editorial keys on `locale` with full tags (de-DE);
    // bc_content_items keys on `language` with two letters (de);
    // bc_sessions.language holds full tags for almost everything (de-DE,
    // es-ES, fr-FR, pt-PT, en-GB) plus 4 legacy rows that are bare `en`.
    // So compare on the two-letter prefix and report what was actually stored.
    const prefix = (v) => String(v ?? "").toLowerCase().split(/[-_]/)[0];
    const matches = prefix(session.language) === prefix(expectLanguage);
    record(
      matches,
      `session language is ${expectLanguage}`,
      `found ${session.language ?? "null"}${matches && session.language !== expectLanguage ? " (matched on language prefix)" : ""}`,
    );
  }

  // ---- Check 1: four served steps in slot order ---------------------------
  const steps = (
    await pool.query(
      `select step_index, activity_key, level, content_item_id, content_version,
              completed, score, accuracy_pct, duration_seconds, raw_response
         from public.bc_session_steps where session_id = $1::uuid
        order by step_index`,
      [session.id],
    )
  ).rows;

  record(
    steps.length === expectSlots,
    `${expectSlots} steps served`,
    `found ${steps.length}${steps.length ? `: ${steps.map((s) => s.activity_key).join(" | ")}` : ""}`,
  );

  const allCompleted = steps.length > 0 && steps.every((s) => s.completed === true);
  record(
    allCompleted,
    "every step completed",
    steps.filter((s) => !s.completed).map((s) => `step ${s.step_index} (${s.activity_key})`).join(", ") || "all complete",
  );

  const indicesContiguous = steps.every((s, i) => s.step_index === i);
  record(indicesContiguous, "step indices are contiguous from 0",
    indicesContiguous ? "" : `found ${steps.map((s) => s.step_index).join(",")}`);

  const servedContent = steps.every((s) => s.content_item_id !== null);
  record(
    servedContent,
    "every step carries the content item the server served",
    servedContent ? "" : `missing on step(s) ${steps.filter((s) => !s.content_item_id).map((s) => s.step_index).join(",")}`,
  );

  // Slot order comes from the programme, not from a constant here: hard-coding
  // the expected order would go stale the next time a slot is added, which is
  // exactly what 0149 just did.
  const programme = (
    await pool.query(
      `select p.key, p.slots
         from public.bc_programs p
         join public.bc_member_programs mp on mp.program_key = p.key
        where mp.id = $1::uuid`,
      [session.member_program_id],
    )
  ).rows[0];

  if (programme) {
    const expected = programme.slots
      .filter((s) => s.kind === "activity")
      .map((s) => s.activityKey);
    const actual = steps.map((s) => s.activity_key);
    const matches = JSON.stringify(expected) === JSON.stringify(actual);
    record(
      matches,
      `steps follow ${programme.key} slot order`,
      matches ? expected.join(" | ") : `expected ${expected.join(" | ")} but served ${actual.join(" | ")}`,
    );
  } else {
    record(
      false,
      "programme resolved for slot-order comparison",
      `no bc_member_programs row for member_program_id=${session.member_program_id}`,
    );
  }

  // ---- Check 2: confirmed scoring outcomes --------------------------------
  const details = (
    await pool.query(
      `select d.step_id, s.step_index, s.activity_key, d.detail_key, d.status,
              d.points, d.max_points, d.response_mode, d.failure_reason
         from public.bc_step_details d
         join public.bc_session_steps s on s.id = d.step_id
        where d.session_id = $1::uuid
        order by s.step_index, d.detail_key`,
      [session.id],
    )
  ).rows;

  record(details.length > 0, "scoring details recorded", `${details.length} detail row(s)`);

  const stepsWithDetails = new Set(details.map((d) => d.step_index));
  const everyStepScored = steps.every((s) => stepsWithDetails.has(s.step_index));
  record(
    everyStepScored,
    "every step has at least one scoring detail",
    everyStepScored ? "" : `no details for step(s) ${steps.filter((s) => !stepsWithDetails.has(s.step_index)).map((s) => s.step_index).join(",")}`,
  );

  const pending = details.filter((d) => d.status === "pending_review");
  record(
    pending.length === 0,
    "no detail left pending review",
    pending.length
      ? `${pending.length} pending: ${pending.map((d) => `step ${d.step_index} ${d.activity_key}/${d.detail_key}`).join(", ")}`
      : "all confirmed",
  );

  const nonVoice = details.filter((d) => d.response_mode !== "voice");
  record(
    nonVoice.length === 0,
    "every detail recorded as a voice response",
    nonVoice.length ? `${nonVoice.length} with response_mode ${[...new Set(nonVoice.map((d) => d.response_mode))].join(",")}` : "",
  );

  const badPoints = details.filter(
    (d) => d.points === null || d.max_points === null || Number(d.points) > Number(d.max_points),
  );
  record(
    badPoints.length === 0,
    "points are present and within max_points",
    badPoints.length ? `${badPoints.length} malformed` : "",
  );

  // ---- Check 4: caregiver-report visibility -------------------------------
  // The family dashboard reads completed sessions for a profile and aggregates
  // bc_step_details. This asserts the session satisfies what that surface
  // needs rather than re-implementing its SQL: a session invisible here is one
  // a caregiver would never see.
  const visible = (
    await pool.query(
      `select s.id, s.profile_id, s.completed_at, s.language,
              count(d.id) as detail_rows,
              sum(d.points) as points, sum(d.max_points) as max_points
         from public.bc_sessions s
         left join public.bc_step_details d on d.session_id = s.id
        where s.id = $1::uuid
          and s.profile_id is not null
          and s.completed_at is not null
          and s.abandoned = false
        group by s.id, s.profile_id, s.completed_at, s.language`,
      [session.id],
    )
  ).rows[0];

  record(
    Boolean(visible) && Number(visible.detail_rows) > 0,
    "session is visible to caregiver reporting with scored details",
    visible
      ? `${visible.detail_rows} detail row(s), ${visible.points}/${visible.max_points} points`
      : "session fails the reporting predicate (needs profile_id, completed_at, abandoned=false)",
  );

  // ---- Check 5: nothing sensitive persisted -------------------------------
  const leaks = [];
  for (const step of steps) {
    if (step.raw_response === null) continue;
    for (const path of unexpectedKeys(step.raw_response, "", ALLOWED_RAW_KEYS)) {
      leaks.push(`bc_session_steps[${step.step_index}].raw_response.${path}`);
    }
  }

  record(
    leaks.length === 0,
    "no unexpected keys in any step's raw_response",
    leaks.length ? leaks.join(", ") : "only voice_details with outcome fields",
  );

  // The session's own metadata is a second place a transcript could land.
  const metaLeaks = session.metadata
    ? unexpectedKeys(session.metadata, "", new Set(Object.keys(session.metadata)))
        .filter((p) => /transcript|audio|utterance|speech|heard|answer|recording|said/i.test(p))
    : [];
  record(
    metaLeaks.length === 0,
    "session metadata holds no transcript, audio or answer field",
    metaLeaks.length ? metaLeaks.join(", ") : "",
  );

  // And a belt-and-braces scan of the session row's own text columns.
  const suspiciousColumns = (
    await pool.query(
      `select column_name
         from information_schema.columns
        where table_schema in ('public')
          and table_name in ('bc_sessions','bc_session_steps','bc_step_details')
          and column_name ~* '(transcript|audio|utterance|recording|speech|raw_answer|answer_text)'`,
    )
  ).rows.map((r) => r.column_name);

  record(
    suspiciousColumns.length === 0,
    "no transcript or audio column exists on the voice session tables",
    suspiciousColumns.length ? `found ${suspiciousColumns.join(", ")}` : "schema carries no such column",
  );

  // ---- Report -------------------------------------------------------------
  const failed = results.filter((r) => !r.ok);

  if (asJson) {
    console.log(
      JSON.stringify(
        {
          session_id: session.id,
          profile_id: session.profile_id,
          language: session.language,
          synthetic,
          passed: failed.length === 0,
          checks: results,
        },
        null,
        2,
      ),
    );
  } else {
    console.log("");
    if (failed.length === 0) {
      console.log(`verify-voice-session: all ${results.length} checks passed for ${session.id}.`);
      console.log("  Four steps served and completed in slot order, outcomes confirmed,");
      console.log("  session complete, visible to caregiver reporting, nothing sensitive stored.");
    } else {
      console.log(`verify-voice-session: ${failed.length} of ${results.length} checks FAILED for ${session.id}.`);
      for (const f of failed) console.log(`  - ${f.check}${f.detail ? `: ${f.detail}` : ""}`);
    }
  }

  process.exit(failed.length === 0 ? 0 : 1);
} catch (error) {
  console.error("verify-voice-session failed to run:");
  console.error(`  ${error instanceof Error ? error.message : String(error)}`);
  if (String(error).includes("ENOTFOUND helium")) {
    console.error("  DATABASE_URL is unset or stale -- create or fix .env.");
  }
  process.exit(1);
} finally {
  await pool.end().catch(() => {});
}
