/**
 * One real Brain Coach engine smoke session against the configured database.
 *
 * Usage from the B2C repository root:
 *   Copy-Item .env.example .env   # if needed, then set DATABASE_URL to the Development pooler URL
 *   npx tsx scripts/bc-smoke-session.ts
 *
 * This imports the engine directly; no HTTP route or server bootstrap is used.
 */
import "dotenv/config";
import pg from "pg";
import { createBrainCoachEngine, brainCoachPrograms } from "../server/lib/brainCoach/index.js";

const profileId = "test-debug-user-001";
const clientResultId = `phase2a-smoke-${new Date().toISOString().replace(/[:.]/g, "-")}`;

function normalizeDatabaseUrl(value: string): string {
  const url = new URL(value);
  const isSupabase = url.hostname === "supabase.com" || url.hostname.endsWith(".supabase.com");
  if (
    isSupabase
    && url.searchParams.get("sslmode") === "require"
    && !url.searchParams.has("uselibpqcompat")
  ) {
    url.searchParams.set("uselibpqcompat", "true");
  }
  return url.toString();
}

function rawResponseFor(activityKey: string): Record<string, unknown> {
  switch (activityKey) {
    case "remember_later":
      return { ongoing_correct: 3, ongoing_total: 4, ongoing_false_alarms: 0, completed: true };
    case "number_trails":
      return { nodes_correct: 7, nodes_total: 8, errors: 1, completed: true };
    case "dual_task_walk":
      return { serial7s_attempts: 6, serial7s_correct: 5, tap_hits: 2, tap_misses: 0, tap_false_positives: 1 };
    case "listen_closely":
      return { correct: 3, attempted: 4, target_total: 4, hits: 3, misses: 1, false_positives: 0 };
    case "face_name_match":
      return {
        n2f_attempts: 4, n2f_correct: 3,
        f2n_attempts: 4, f2n_correct: 3,
        completed: true, duration_seconds: 45,
      };
    default:
      return { correct: 1, attempted: 1, completed: true };
  }
}

const rawDatabaseUrl = process.env.DATABASE_URL;
if (!rawDatabaseUrl) {
  throw new Error("DATABASE_URL is missing. Copy .env.example to .env and set the Supabase Development pooler URL.");
}

const pool = new pg.Pool({ connectionString: normalizeDatabaseUrl(rawDatabaseUrl) });

try {
  const memberStateResult = await pool.query(
    "select has_screen from public.bc_member_state where profile_id = $1",
    [profileId],
  );
  const memberState = memberStateResult.rows[0];
  if (!memberState) throw new Error(`No bc_member_state row found for ${profileId}`);
  if (!memberState.has_screen) throw new Error(`The smoke profile ${profileId} must have has_screen=true`);

  const program = brainCoachPrograms.find((candidate) => candidate.key === "memory_and_focus");
  if (!program) throw new Error("memory_and_focus is not defined in the engine");

  const engine = createBrainCoachEngine(pool);
  const member = { profileId, language: "es", hasScreen: memberState.has_screen as boolean };
  const started = await engine.sessionRunner.startSession(member, program, "screen", clientResultId);
  if (!started.currentStep) throw new Error("Engine did not create the first step");

  const printedSteps: Array<{
    step_index: number;
    activity_key: string;
    level: number;
    content_item_id: string | null;
  }> = [];
  let current = started.currentStep;

  for (let stepIndex = 0; stepIndex < program.slots.length; stepIndex += 1) {
    printedSteps.push({
      step_index: current.step.stepIndex,
      activity_key: current.step.activityKey,
      level: current.step.level,
      content_item_id: current.step.contentItemId,
    });

    const recorded = await engine.sessionRunner.recordStep(
      started.session.id,
      stepIndex,
      rawResponseFor(current.step.activityKey),
    );
    if (stepIndex < program.slots.length - 1) {
      if (!recorded.nextStep) throw new Error(`Engine omitted step ${stepIndex + 1}`);
      current = recorded.nextStep;
    } else if (recorded.nextStep) {
      throw new Error("Engine returned an unexpected fourth step");
    }
  }

  const completed = await engine.sessionRunner.completeSession(started.session.id);
  console.log(JSON.stringify({
    session_id: completed.id,
    mode: completed.mode,
    source: completed.source,
    steps: printedSteps,
  }, null, 2));

  const verificationQueries: Record<string, string> = {
    session_summary: `select s.id, s.mode, s.source, count(st.*) as steps,
       array_agg(st.activity_key order by st.step_index) as activities,
       array_agg(st.level order by st.step_index) as levels
  from bc_sessions s join bc_session_steps st on st.session_id = s.id
 group by s.id, s.mode, s.source;`,
    distinct_activities: `select session_id, count(*) as steps, count(distinct activity_key) as distinct_activities
    from bc_session_steps group by session_id;`,
    session_steps: `select activity_key, level, content_item_id from bc_session_steps
   order by step_index;`,
    program_enrollment: `select program_key, sessions_completed, state from bc_member_programs;`,
  };
  for (const [name, query] of Object.entries(verificationQueries)) {
    const result = await pool.query(query);
    console.log(`\n${name}: ${JSON.stringify(result.rows)}`);
  }
} finally {
  await pool.end();
}
