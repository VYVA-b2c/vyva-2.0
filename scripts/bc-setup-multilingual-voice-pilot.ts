/* eslint-disable @typescript-eslint/no-explicit-any -- manual script reading untyped JSON from the server under test */
/**
 * Development-only setup for the controlled German, Spanish and French Studio test.
 *
 * It creates three fully authenticatable synthetic accounts *through the
 * supported application flow* — POST /api/auth/register, the same route a real
 * signup uses — and never inserts into any auth table. `setup_for: "self"`
 * makes the profile id equal the user id, which is what the practice route's
 * self-access check requires; nothing here fabricates that relationship.
 *
 * It then enrolls each account in its own voice programme, and proves the
 * configuration end to end against the real Express routes in process:
 * /practice/status reports enabled with the right allowlist, and a session can
 * actually start for each programme.
 *
 * Secrets: the three passwords come from the environment and are never printed,
 * written to a file, or stored anywhere by this script. It generates no
 * credentials of its own, so there is nothing for it to leak and nothing for a
 * later run to have to find. Emails, profile ids and the Vercel variable
 * values it reports are not secrets.
 *
 * Probe sessions: each session it starts is abandoned again through the real
 * authenticated abandon endpoint before the script exits, including when a
 * later assertion fails. An unclosed voice session row stays open for good —
 * `start` mints a new row rather than adopting an orphan — so leaving one
 * behind would quietly pollute the member's history that the microphone run is
 * about to be judged against. Nothing is deleted; abandonment is a state
 * change the application itself performs.
 *
 * What it deliberately does NOT do:
 *   - It does not speak. The microphone sessions are run by a person in VYVA
 *     Studio against the deployment; this only makes them possible.
 *   - It does not mint a token for the deployment. The JWT it obtains is signed
 *     with this process's JWT_SECRET and is valid in process only. The bearer
 *     token for the live verifier comes from signing in to the deployment as
 *     these accounts.
 *   - It does not touch content, scoring, programme slots, or any real user.
 *
 *   NODE_ENV=development MULTILINGUAL_VOICE_PILOT=true DATABASE_URL=... \
 *     VOICE_PILOT_DE_PASSWORD=... VOICE_PILOT_ES_PASSWORD=... \
 *     VOICE_PILOT_FR_PASSWORD=... \
 *     npx tsx scripts/bc-setup-multilingual-voice-pilot.ts
 */
import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import express from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import type { AddressInfo } from "node:net";

const ref = "atrcywgzhbylcwxzgskt";

/** One account and programme per language. Both ids are synthetic by design. */
const members = [
  {
    language: "de", programKey: "voice_practice_de_v1",
    email: "dev-synthetic-voice-de@vyva.invalid", passwordVar: "VOICE_PILOT_DE_PASSWORD",
  },
  {
    language: "es", programKey: "voice_practice_es_v1",
    email: "dev-synthetic-voice-es@vyva.invalid", passwordVar: "VOICE_PILOT_ES_PASSWORD",
  },
  {
    language: "fr", programKey: "voice_practice_fr_v1",
    email: "dev-synthetic-voice-fr@vyva.invalid", passwordVar: "VOICE_PILOT_FR_PASSWORD",
  },
] as const;

const connection = process.env.DATABASE_URL;
if (process.env.NODE_ENV !== "development" || process.env.MULTILINGUAL_VOICE_PILOT !== "true" || !connection) {
  throw Error("Multilingual pilot setup requires explicit Development opt-in");
}
const database = new URL(connection);
const approved = database.hostname === `db.${ref}.supabase.co` ||
  (database.hostname.endsWith(".pooler.supabase.com") && decodeURIComponent(database.username).endsWith(`.${ref}`));
if (!approved) throw Error("Refusing any database except the approved Development project");

/**
 * All passwords must be supplied explicitly. The script neither invents one
 * nor remembers one, so the operator owns them and a re-run of an existing
 * account signs in with the same value rather than resetting anything. The
 * length floor is the register route's own (registerSchema, min 8); checking it
 * here turns a 400 from a later HTTP call into an answer up front. The values
 * are never echoed, not even truncated.
 */
const passwords = new Map<string, string>();
for (const member of members) {
  const value = process.env[member.passwordVar] ?? "";
  if (value.length < 8) {
    throw Error(`${member.passwordVar} must be set to at least 8 characters (it is never printed or stored)`);
  }
  passwords.set(member.language, value);
}

process.env.JWT_SECRET ??= randomUUID();

// The route gates stay in force; this only satisfies them for the three
// synthetic ids, in this process, so /status and the start path can be proven.
process.env.VERCEL_ENV = "production";
process.env.VYVA_BRAIN_COACH_PRODUCT_TOKEN ??= randomBytes(32).toString("hex");
process.env.BRAIN_COACH_VOICE_PROVIDER = "openai";
process.env.BRAIN_COACH_VOICE_PROGRAM_KEYS = members.map(m => m.programKey).join(",");

const { pool } = await import("../server/db.js");
const { authRouter } = await import("../server/routes/auth.js");
const { authMiddleware, requireUser } = await import("../server/middleware/auth.js");
const { default: brainCoach } = await import("../server/routes/brainCoach.js");

let server: ReturnType<express.Express["listen"]> | undefined;
const report: Array<Record<string, unknown>> = [];

/** Every session this run started, so the cleanup can reach all of them. */
const probes: Array<{ language: string; sessionId: string; token: string }> = [];
const profileIds: string[] = [];

try {
  const app = express();
  // This harness binds to 127.0.0.1 on an ephemeral port and lives for the
  // length of the script, but it mounts routes that perform authorization, so
  // it carries the same limiter shape as server/index.ts rather than being an
  // unlimited copy of them. The limit is well above what this script issues.
  app.use(express.json(), rateLimit({
    windowMs: 60_000,
    limit: 240,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    keyGenerator: req => ipKeyGenerator(req.ip),
  }), authMiddleware);
  app.use("/api/auth", authRouter);
  app.use("/api/brain-coach", requireUser, brainCoach);
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((done, fail) => {
    if (server!.listening) done();
    else { server!.once("listening", done); server!.once("error", fail); }
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const post = async (path: string, body: unknown, token?: string) => {
    const response = await fetch(`${base}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: (await response.json().catch(() => null)) as any };
  };
  const get = async (path: string, token: string) => {
    const response = await fetch(`${base}${path}`, { headers: { authorization: `Bearer ${token}` } });
    return { status: response.status, body: (await response.json().catch(() => null)) as any };
  };

  try {
    // The programme must exist, be active and be voice-deliverable before an
    // account is pointed at it. Failing here means 0149 is not applied.
    const programmes = (await pool.query(
      `select key, is_active, needs_screen, jsonb_array_length(slots) as slots
         from public.bc_programs where key = any($1::text[])`,
      [members.map(m => m.programKey)],
    )).rows;
    assert.equal(programmes.length, members.length, "all voice programmes must exist");
    for (const programme of programmes) {
      assert.equal(programme.is_active, true, `${programme.key} must be active`);
      assert.equal(programme.needs_screen, false, `${programme.key} must be voice-deliverable`);
      assert.equal(Number(programme.slots), 4, `${programme.key} must carry four slots`);
    }

    for (const member of members) {
      const password = passwords.get(member.language)!;

      const registered = await post("/api/auth/register", {
        email: member.email, password, setup_for: "self", language: member.language,
      });

      let authenticated: { status: number; body: any };
      if (registered.status === 201) {
        authenticated = registered;
      } else if (registered.status === 409) {
        // An earlier run created this account. Sign in with the same supplied
        // password; this script never resets one.
        authenticated = await post("/api/auth/login", { email: member.email, password });
        assert.equal(
          authenticated.status, 200,
          `${member.email} exists but ${member.passwordVar} does not sign it in (status ${authenticated.status}). ` +
          `Supply the password that account was created with, or remove the account through the admin surface.`,
        );
      } else {
        throw Error(`register failed for ${member.language}: ${registered.status} ${JSON.stringify(registered.body)}`);
      }

      const token: string = authenticated.body?.token;
      const profileId: string = authenticated.body?.activeProfileId ?? authenticated.body?.userId;
      assert.ok(typeof token === "string" && token.length > 0, "auth must return a bearer token");
      assert.ok(typeof profileId === "string" && profileId.length > 0, "auth must return the account id");
      assert.equal(authenticated.body.activeProfileId, authenticated.body.userId,
        "a self signup must leave the active profile id equal to the account id");
      assert.equal(authenticated.body.needsProfileSetup, false,
        "the practice route refuses an account that still needs profile setup");
      profileIds.push(profileId);

      // setup_for: "self" is what makes profile id == user id. Assert it rather
      // than trust it: the whole self-access path depends on it.
      const profile = (await pool.query(
        "select id, language, language_preference from public.profiles where id = $1", [profileId],
      )).rows[0];
      assert.ok(profile, `a profile must exist for ${member.language}`);
      assert.equal(profile.id, profileId, "the profile id must equal the account id");
      assert.equal(profile.language, member.language, `profile language must be ${member.language}`);

      await pool.query(
        `insert into public.bc_member_programs(profile_id, program_key, state, assigned_by)
           values ($1, $2, 'active', 'dev-multilingual-voice-pilot')
         on conflict do nothing`,
        [profileId, member.programKey],
      );
      const enrollment = (await pool.query(
        "select count(*)::int as n from public.bc_member_programs where profile_id=$1 and program_key=$2 and state='active'",
        [profileId, member.programKey],
      )).rows[0];
      assert.equal(enrollment.n, 1, `exactly one active enrollment for ${member.language}`);

      // Both allowlists carry this id for the rest of the run, which is what
      // the deployment's environment variables must also say.
      const pilots = (process.env.VYVA_BRAIN_COACH_VOICE_PILOT_USER_IDS ?? "").split(",").filter(Boolean);
      process.env.VYVA_BRAIN_COACH_VOICE_PILOT_USER_IDS = [...pilots, profileId].join(",");
      const qa = (process.env.BRAIN_COACH_VOICE_QA_USER_IDS ?? "").split(",").filter(Boolean);
      process.env.BRAIN_COACH_VOICE_QA_USER_IDS = [...qa, profileId].join(",");

      const status = await get("/api/brain-coach/practice/status", token);
      assert.equal(status.status, 200, "/practice/status must answer");
      assert.equal(status.body.enabled, true, `/practice/status must report enabled for ${member.language}`);
      assert.equal(status.body.profileId, profileId, "/practice/status must name this profile");
      assert.deepEqual(
        status.body.practicePrograms, members.map(m => m.programKey),
        "/practice/status must report the whole allowlist",
      );

      // The programme this member is enrolled in must actually start, and the
      // plan must carry the four slots 0149 put there.
      const started = await post("/api/brain-coach/practice/sessions", {
        program_key: member.programKey, mode: "voice", device_type: "web", client_result_id: randomUUID(),
      }, token);
      assert.equal(started.status, 200, `a ${member.language} session must start: ${JSON.stringify(started.body)}`);
      const sessionId = started.body.session?.id;
      assert.ok(sessionId, "a started session must have an id");
      // Recorded before the assertions below, so a failure in any of them
      // still leaves the cleanup able to close this session.
      probes.push({ language: member.language, sessionId, token });

      const row = (await pool.query(
        `select language, is_synthetic, jsonb_array_length(metadata->'voice_content_ids') as planned,
                metadata->>'program_key' as program_key
           from public.bc_sessions where id = $1`, [sessionId],
      )).rows[0];
      assert.equal(row.program_key, member.programKey, "the session must record its programme");
      assert.equal(Number(row.planned), 4, "the session plan must carry four content items");
      assert.equal(row.is_synthetic, true, "the session must be marked synthetic");
      assert.ok(
        String(row.language).toLowerCase().startsWith(member.language),
        `session language ${row.language} must be a ${member.language} locale`,
      );

      // An unlisted programme must still be refused for this very member.
      const refused = await post("/api/brain-coach/practice/sessions", {
        program_key: "voice_practice_pt_v1", mode: "voice", device_type: "web", client_result_id: randomUUID(),
      }, token);
      assert.equal(refused.status, 403, "an unlisted programme must be refused");

      // The plan is proven, so close the probe through the application's own
      // abandon endpoint rather than leaving it open or touching the row.
      const abandoned = await post(`/api/brain-coach/practice/sessions/${sessionId}/abandon`, {}, token);
      assert.equal(abandoned.status, 200,
        `the ${member.language} probe session must abandon: ${JSON.stringify(abandoned.body)}`);
      assert.equal(abandoned.body.session?.abandoned, true, "the abandon response must report the session closed");

      report.push({
        language: member.language, email: member.email, programKey: member.programKey, profileId,
        sessionLanguage: row.language, probeSessionId: sessionId, probeAbandoned: true,
      });
    }

    // Every probe closed, by the row rather than by the response that claimed
    // it, and no session of any synthetic member left open by anything.
    const closed = (await pool.query(
      "select id, abandoned, completed_at from public.bc_sessions where id = any($1::uuid[])",
      [probes.map(p => p.sessionId)],
    )).rows;
    assert.equal(closed.length, probes.length, "every probe session must still exist; nothing is deleted here");
    for (const session of closed) {
      assert.equal(session.abandoned, true, `probe session ${session.id} must be abandoned`);
    }
    const open = (await pool.query(
      `select id, metadata->>'program_key' as program_key, started_at
         from public.bc_sessions
        where profile_id = any($1::text[]) and completed_at is null and abandoned = false
        order by started_at`,
      [profileIds],
    )).rows;
    assert.equal(
      open.length, 0,
      `no synthetic member may be left with an open session, found: ${JSON.stringify(open)}`,
    );

    console.log("Multilingual voice pilot ready.\n");
    console.table(report);
    console.log("\nSet these on the deployment, then sign in as each account there to get its bearer token:");
    console.log(`  BRAIN_COACH_VOICE_PROGRAM_KEYS=${members.map(m => m.programKey).join(",")}`);
    console.log(`  VYVA_BRAIN_COACH_VOICE_PILOT_USER_IDS=${profileIds.join(",")}`);
    console.log(`  BRAIN_COACH_VOICE_QA_USER_IDS=${profileIds.join(",")}`);
    console.log("\nThe probe sessions above were started to prove the plan and then abandoned, so each");
    console.log("member starts the microphone run with no session open. Certify the runs with");
    console.log("npm run check:voice-session. Passwords were read from the environment and are not");
    console.log("stored by this script.");
  } finally {
    // Best effort, after any failure above: abandoning an already-abandoned
    // session is a no-op, so this is safe to attempt for every probe.
    for (const probe of probes) {
      try {
        await post(`/api/brain-coach/practice/sessions/${probe.sessionId}/abandon`, {}, probe.token);
      } catch (error) {
        console.error(`Could not close ${probe.language} probe session ${probe.sessionId}:`,
          error instanceof Error ? error.message : String(error));
      }
    }
  }
} finally {
  if (server) await new Promise<void>(done => server!.close(() => done()));
  await pool.end().catch(() => {});
}
