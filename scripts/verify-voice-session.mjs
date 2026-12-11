#!/usr/bin/env node
/**
 * Validates the database outcome of a VYVA Studio voice session.
 *
 * A multilingual voice session is driven by the VYVA Studio agent through a
 * microphone, which no automated check can do. This is the other half: run the
 * natural conversation in Studio, then point this at the session it produced
 * and it reports whether the database says what it should.
 *
 * READ-ONLY. It writes nothing and does not create, drive or complete a
 * session.
 *
 * WHAT IT REQUIRES
 *
 *   1. bc_sessions.is_synthetic = true. No override.
 *   2. The intended Voice programme session: mode 'voice',
 *      metadata.voice_api 'v1', metadata.program_key equal to the programme
 *      asked for -- not merely the member's newest row.
 *   3. completed_at set and abandoned false.
 *   4. Ordered step content_item_ids equal to metadata.voice_content_ids,
 *      position by position.
 *   5. EVERY scoring detail status = 'confirmed'. Not "no pending_review":
 *      'skipped' and 'technical_failure' are real values and neither is a pass.
 *   6. Served content still active, and aligned on activity, level and
 *      language, including Voice-reader eligibility (editorial engine_level =
 *      pointer level).
 *   7. No transcript, audio or raw answer persisted.
 *   8. Caregiver visibility, by an authorized HTTP GET when credentials are
 *      given. Without them the SQL predicate runs instead and is labelled an
 *      APPROXIMATION; the session is then not reported as certified.
 *
 * The judgements live in scripts/voiceSessionChecks.mjs, pure and tested with
 * fixtures for every failure mode above. This file is the database and HTTP
 * half. Same split as bcContentDrift.mjs.
 *
 * WHY THAT SPLIT
 *
 * The first version judged inline against live rows, so its negative paths
 * could never be exercised -- and it shipped rejecting 'pending_review' alone
 * while 'skipped' and 'technical_failure' sailed through. A verifier that
 * cannot fail on purpose cannot certify anything.
 *
 * Needs DATABASE_URL set to the Supabase pooler URL -- copy .env.example to
 * .env. Never paste a connection string into a chat or a commit.
 *
 * USAGE
 *
 *   npm run check:voice-session -- --session <uuid> --programme voice_practice_de_v1
 *   npm run check:voice-session -- --profile <id> --expect-language de
 *   npm run check:voice-session -- --session <uuid> \
 *       --caregiver-base-url https://... --caregiver-token "$TOKEN"
 *   npm run check:voice-session -- --session <uuid> --json
 *
 * Exit 0 only when every check passes AND caregiver visibility was really
 * verified. Exit 1 on any finding, or when it could only be approximated.
 */

import "dotenv/config";
import pg from "pg";

import { langPrefix, runChecks } from "./voiceSessionChecks.mjs";

const argv = process.argv.slice(2);
const flag = (name) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : null;
};
const has = (name) => argv.includes(`--${name}`);

const sessionArg = flag("session");
const profileArg = flag("profile");
const expectLanguage = flag("expect-language");
const programmeArg = flag("programme");
const expectedStepCount = Number(flag("expect-steps") ?? 4);
const caregiverBaseUrl = flag("caregiver-base-url") || process.env.CAREGIVER_BASE_URL || null;
const caregiverToken = flag("caregiver-token") || process.env.CAREGIVER_TOKEN || null;
const asJson = has("json");

if (!sessionArg && !profileArg) {
  console.error("Give --session <uuid> or --profile <profile-id>.");
  console.error("  --programme voice_practice_de_v1   require this programme (recommended)");
  console.error("  --expect-language de               require this session language");
  console.error("  --expect-steps 4                   slot count to require (default 4)");
  console.error("  --caregiver-base-url URL           real authorized caregiver GET");
  console.error("  --caregiver-token TOKEN            bearer token for that GET");
  console.error("  --json                             machine-readable output");
  process.exit(1);
}

// A programme can be derived from the language, but only for the voice
// practice family. Naming it explicitly is better and is what the usage
// recommends.
const expectedProgramKey =
  programmeArg ||
  (expectLanguage ? `voice_practice_${langPrefix(expectLanguage)}_v1` : null);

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

const pool = new pg.Pool({ connectionString, max: 2 });

try {
  // ---- Resolve the session -------------------------------------------------
  // Selecting by profile alone would return the member's newest row whatever
  // it was, so the programme and Voice-API selectors are part of the lookup
  // rather than only of the verdict.
  let session;
  if (sessionArg) {
    session = (
      await pool.query(`select * from public.bc_sessions where id = $1::uuid`, [sessionArg])
    ).rows[0];
  } else {
    const conditions = [
      "profile_id = $1",
      "mode = 'voice'",
      "metadata->>'voice_api' = 'v1'",
    ];
    const values = [profileArg];
    if (expectedProgramKey) {
      conditions.push(`metadata->>'program_key' = $${values.length + 1}`);
      values.push(expectedProgramKey);
    }
    session = (
      await pool.query(
        `select * from public.bc_sessions
          where ${conditions.join(" and ")}
          order by started_at desc nulls last limit 1`,
        values,
      )
    ).rows[0];
  }

  if (!session) {
    console.error(
      sessionArg
        ? `No session ${sessionArg}.`
        : `No voice-API session for profile ${profileArg}${expectedProgramKey ? ` on ${expectedProgramKey}` : ""}.`,
    );
    process.exit(1);
  }

  // ---- Load the rows the checks need --------------------------------------
  const steps = (
    await pool.query(
      `select step_index, activity_key, level, content_item_id, content_version,
              completed, score, accuracy_pct, duration_seconds, raw_response
         from public.bc_session_steps where session_id = $1::uuid
        order by step_index`,
      [session.id],
    )
  ).rows;

  const details = (
    await pool.query(
      `select s.step_index, s.activity_key, d.detail_key, d.status, d.points,
              d.max_points, d.response_mode, d.failure_reason
         from public.bc_step_details d
         join public.bc_session_steps s on s.id = d.step_id
        where d.session_id = $1::uuid
        order by s.step_index, d.detail_key`,
      [session.id],
    )
  ).rows;

  // Content alignment, including the Voice reader's own level agreement. The
  // editorial join is left so a touch row, or a pointer with no editorial
  // source, still produces a row rather than vanishing from the comparison.
  const contentRows = steps.length
    ? (
        await pool.query(
          `select c.id as content_item_id, c.activity_key, c.level, c.language,
                  c.is_active, v.engine_level as editorial_engine_level,
                  (c.payload ? 'editorial_item_id') as is_voice_pointer
             from public.bc_content_items c
             left join bc_editorial.voice_practice_items v
               on v.id::text = c.payload->>'editorial_item_id'
            where c.id = any($1::uuid[])`,
          [steps.map((s) => s.content_item_id).filter(Boolean)],
        )
      ).rows
    : [];

  // ---- Row-level checks ---------------------------------------------------
  const findings = runChecks({
    session,
    steps,
    details,
    contentRows,
    options: { expectedProgramKey, expectedLanguage: expectLanguage, expectedStepCount },
  });

  // ---- Caregiver visibility ----------------------------------------------
  // The real surface is GET /api/caregiver/brain-coach/:profileId/voice-practice
  // behind requireUser. With credentials this performs that request. Without
  // them it runs the SQL predicate and says plainly that it approximated.
  let caregiver = { mode: "approximation", verified: false, detail: "" };

  if (caregiverBaseUrl && caregiverToken) {
    const url = `${caregiverBaseUrl.replace(/\/$/, "")}/api/caregiver/brain-coach/${encodeURIComponent(session.profile_id)}/voice-practice`;
    try {
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${caregiverToken}`, Accept: "application/json" },
      });
      const text = await res.text();
      if (!res.ok) {
        caregiver = {
          mode: "http",
          verified: false,
          detail: `GET ${url} returned ${res.status}`,
        };
        findings.push({ code: "caregiver_http_failed", message: `caregiver GET returned ${res.status}` });
      } else {
        const seen = text.includes(session.id);
        caregiver = {
          mode: "http",
          verified: seen,
          detail: seen
            ? `session present in the authorized caregiver response (${res.status})`
            : `session ABSENT from the authorized caregiver response (${res.status})`,
        };
        if (!seen) {
          findings.push({
            code: "caregiver_session_absent",
            message: "the authorized caregiver response does not contain this session",
          });
        }
      }
    } catch (error) {
      caregiver = {
        mode: "http",
        verified: false,
        detail: `GET ${url} failed: ${error instanceof Error ? error.message : String(error)}`,
      };
      findings.push({ code: "caregiver_http_error", message: caregiver.detail });
    }
  } else {
    const row = (
      await pool.query(
        `select s.id, count(d.id) as detail_rows
           from public.bc_sessions s
           left join public.bc_step_details d on d.session_id = s.id
          where s.id = $1::uuid
            and s.profile_id is not null
            and s.completed_at is not null
            and s.abandoned = false
          group by s.id`,
        [session.id],
      )
    ).rows[0];
    caregiver = {
      mode: "approximation",
      verified: false,
      detail: row && Number(row.detail_rows) > 0
        ? `SQL predicate satisfied (${row.detail_rows} detail rows) — NOT a check of the caregiver endpoint`
        : "SQL predicate NOT satisfied (needs profile_id, completed_at, abandoned=false and scored details)",
    };
    if (!row || Number(row.detail_rows) === 0) {
      findings.push({
        code: "caregiver_predicate_failed",
        message: "session fails the predicate the caregiver surface depends on",
      });
    }
  }

  // ---- Report -------------------------------------------------------------
  const certified = findings.length === 0 && caregiver.verified;

  if (asJson) {
    console.log(
      JSON.stringify(
        {
          session_id: session.id,
          profile_id: session.profile_id,
          language: session.language,
          programme: session.metadata?.program_key ?? null,
          steps: steps.length,
          details: details.length,
          findings,
          caregiver,
          certified,
        },
        null,
        2,
      ),
    );
  } else {
    console.log(`session ${session.id}`);
    console.log(`  profile    ${session.profile_id}`);
    console.log(`  programme  ${session.metadata?.program_key ?? "null"}`);
    console.log(`  language   ${session.language ?? "null"}`);
    console.log(`  steps      ${steps.length} · details ${details.length}`);
    console.log("");

    if (findings.length === 0) {
      console.log(`  ok    every row-level check passed (${steps.length} steps, ${details.length} details all confirmed)`);
    } else {
      console.log(` FAIL  ${findings.length} finding(s):`);
      for (const f of findings) console.log(`        [${f.code}] ${f.message}`);
    }

    console.log("");
    if (caregiver.mode === "http") {
      console.log(`  ${caregiver.verified ? "ok   " : "FAIL "} caregiver visibility by authorized HTTP GET`);
      console.log(`        ${caregiver.detail}`);
    } else {
      console.log("  ----  caregiver visibility: APPROXIMATION ONLY");
      console.log(`        ${caregiver.detail}`);
      console.log("        Pass --caregiver-base-url and --caregiver-token to check the real");
      console.log("        authorized endpoint. Until then caregiver visibility is UNVERIFIED.");
    }

    console.log("");
    if (certified) {
      console.log(`verify-voice-session: ${session.id} CERTIFIED.`);
    } else if (findings.length === 0) {
      console.log(`verify-voice-session: ${session.id} passed every row-level check but is NOT CERTIFIED`);
      console.log("  — caregiver visibility was only approximated.");
    } else {
      console.log(`verify-voice-session: ${session.id} FAILED. Not certified.`);
    }
  }

  process.exit(certified ? 0 : 1);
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
