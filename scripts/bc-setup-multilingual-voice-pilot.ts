/* eslint-disable @typescript-eslint/no-explicit-any -- manual script reading untyped JSON from the server under test */
/**
 * Development-only setup for the controlled German and Spanish Studio test.
 *
 * It creates two fully authenticatable synthetic accounts *through the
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
 * What it deliberately does NOT do:
 *   - It does not speak. The microphone sessions are run by a person in VYVA
 *     Studio against the deployment; this only makes them possible.
 *   - It does not mint a token for the deployment. The JWT it obtains is signed
 *     with this process's JWT_SECRET and is valid in process only. The bearer
 *     token for the live verifier comes from signing in to the deployment as
 *     these accounts.
 *   - It does not touch content, scoring, programme slots, or any real user.
 *
 * Credentials are written to a gitignored file with owner-only permissions and
 * are never printed; only the path is reported.
 *
 *   NODE_ENV=development MULTILINGUAL_VOICE_PILOT=true \
 *     DATABASE_URL=... npx tsx scripts/bc-setup-multilingual-voice-pilot.ts
 */
import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import express from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import type { AddressInfo } from "node:net";

const ref = "atrcywgzhbylcwxzgskt";

/** One account and programme per language. Both ids are synthetic by design. */
const members = [
  { language: "de", programKey: "voice_practice_de_v1", email: "dev-synthetic-voice-de@vyva.invalid" },
  { language: "es", programKey: "voice_practice_es_v1", email: "dev-synthetic-voice-es@vyva.invalid" },
] as const;

const connection = process.env.DATABASE_URL;
if (process.env.NODE_ENV !== "development" || process.env.MULTILINGUAL_VOICE_PILOT !== "true" || !connection) {
  throw Error("Multilingual pilot setup requires explicit Development opt-in");
}
const database = new URL(connection);
const approved = database.hostname === `db.${ref}.supabase.co` ||
  (database.hostname.endsWith(".pooler.supabase.com") && decodeURIComponent(database.username).endsWith(`.${ref}`));
if (!approved) throw Error("Refusing any database except the approved Development project");

process.env.JWT_SECRET ??= randomUUID();

// The route gates stay in force; this only satisfies them for the two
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
const secrets: Array<Record<string, string>> = [];

/**
 * Credentials live outside the repository, owner-readable only. A re-run reads
 * this file to sign in again rather than resetting anything.
 */
const outDir = resolve(process.cwd(), ".review-exports");
const credentialFile = resolve(outDir, "multilingual-voice-pilot-credentials.json");
const existing: Array<{ email?: string; password?: string }> = (() => {
  try { return JSON.parse(readFileSync(credentialFile, "utf8")).accounts ?? []; }
  catch { return []; }
})();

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

  // The programme must exist, be active and be voice-deliverable before an
  // account is pointed at it. Failing here means migration 0149 is not applied.
  const programmes = (await pool.query(
    `select key, is_active, needs_screen, jsonb_array_length(slots) as slots
       from public.bc_programs where key = any($1::text[])`,
    [members.map(m => m.programKey)],
  )).rows;
  assert.equal(programmes.length, members.length, "both voice programmes must exist");
  for (const programme of programmes) {
    assert.equal(programme.is_active, true, `${programme.key} must be active`);
    assert.equal(programme.needs_screen, false, `${programme.key} must be voice-deliverable`);
    assert.equal(Number(programme.slots), 4, `${programme.key} must carry four slots`);
  }

  for (const member of members) {
    // A fresh password per run. It is never logged and never leaves the
    // gitignored credential file.
    const password = `${randomBytes(24).toString("base64url")}aA1!`;

    const registered = await post("/api/auth/register", {
      email: member.email, password, setup_for: "self", language: member.language,
    });

    let authenticated: { status: number; body: any };
    let credential = password;
    if (registered.status === 201) {
      authenticated = registered;
    } else if (registered.status === 409) {
      // An earlier run already created this account, so sign in instead with
      // the credential that run stored. A re-run must not invent a password or
      // reset one, so a missing file is a stop rather than a workaround.
      const stored = existing.find(account => account.email === member.email);
      if (!stored?.password) {
        throw Error(
          `${member.email} exists but ${credentialFile} holds no password for it. Restore that file ` +
          `or remove the account through the admin surface; this script will not reset a password.`,
        );
      }
      credential = stored.password;
      authenticated = await post("/api/auth/login", { email: member.email, password: credential });
      assert.equal(authenticated.status, 200, `sign-in failed for ${member.language}: ${authenticated.status}`);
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

    // Both allowlists carry this id for the rest of the run, which is what the
    // deployment's environment variables must also say.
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
      program_key: "voice_practice_fr_v1", mode: "voice", device_type: "web", client_result_id: randomUUID(),
    }, token);
    assert.equal(refused.status, 403, "an unlisted programme must be refused");

    report.push({
      language: member.language, programKey: member.programKey, profileId,
      sessionLanguage: row.language, probeSessionId: sessionId, synthetic: row.is_synthetic,
    });
    secrets.push({ language: member.language, email: member.email, password: credential, profileId });
  }

  mkdirSync(outDir, { recursive: true, mode: 0o700 });
  const outFile = credentialFile;
  writeFileSync(outFile, `${JSON.stringify({ created: new Date().toISOString(), accounts: secrets }, null, 2)}\n`,
    { mode: 0o600 });

  console.log("Multilingual voice pilot ready.\n");
  console.table(report);
  console.log(`\nCredentials (owner-only, gitignored): ${outFile}`);
  console.log("\nSet these on the deployment, then sign in as each account there to get its bearer token:");
  console.log(`  BRAIN_COACH_VOICE_PROGRAM_KEYS=${members.map(m => m.programKey).join(",")}`);
  console.log(`  VYVA_BRAIN_COACH_VOICE_PILOT_USER_IDS=${report.map(r => r.profileId).join(",")}`);
  console.log(`  BRAIN_COACH_VOICE_QA_USER_IDS=${report.map(r => r.profileId).join(",")}`);
  console.log("\nThe probe sessions above are synthetic and incomplete on purpose: they prove the");
  console.log("start path only. Certify the microphone runs with npm run check:voice-session.");
} finally {
  if (server) await new Promise<void>(done => server!.close(() => done()));
  await pool.end().catch(() => {});
}
