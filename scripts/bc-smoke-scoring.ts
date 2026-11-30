/**
 * Phase 2b end-to-end check against the configured database.
 *
 * Proves three things the unit tests cannot:
 *   1. A correct response in each activity's real contract scores 100 from the
 *      content that was actually served.
 *   2. A response that only reports its own accuracy scores null — the hole
 *      2a left open, where a client could set its own level.
 *   3. Four completed steps in one area at 100% move that area's level from 2
 *      to 3, and a third session the same day does not move it again.
 *
 * Usage from the B2C repository root:
 *   Copy .env.example to .env and set DATABASE_URL to the Development pooler URL
 *   npx tsx scripts/bc-smoke-scoring.ts
 *
 * Imports the engine directly; no HTTP route or server bootstrap.
 * Development only.
 */
import "dotenv/config";
import pg from "pg";
import { createBrainCoachEngine, brainCoachPrograms } from "../server/lib/brainCoach/index.js";
import type { JsonObject } from "../server/lib/brainCoach/core/types.js";

const profileId = "test-debug-user-001";
const stamp = new Date().toISOString().replace(/[:.]/g, "-");

function normalizeDatabaseUrl(value: string): string {
  const url = new URL(value);
  const isSupabase = url.hostname === "supabase.com" || url.hostname.endsWith(".supabase.com");
  if (isSupabase && url.searchParams.get("sslmode") === "require" && !url.searchParams.has("uselibpqcompat")) {
    url.searchParams.set("uselibpqcompat", "true");
  }
  return url.toString();
}

/** A fully correct answer, built from the served payload in the 2b contract. */
function correctResponse(activityKey: string, payload: JsonObject, assetNames: Map<string, string>): JsonObject {
  if (activityKey === "number_trails") {
    const nodes = (payload.nodes ?? []) as Array<{ label?: string }>;
    // Indices, not labels: see the numberTrails scorer on alternating trails.
    return { taps: nodes.map((_node, index) => index), completion_time_ms: 25000, completed: true };
  }
  if (activityKey === "face_name_match") {
    const ids = (payload.persona_ids ?? []) as string[];
    return {
      picks: ids
        .filter((id) => assetNames.has(id))
        .map((id) => ({ prompt_name: assetNames.get(id), chosen_persona_id: id })),
      completed: true,
    };
  }
  if (activityKey === "remember_later") {
    const filler = (payload.filler_stream ?? []) as Array<{ matches_rule?: boolean }>;
    const intentions = (payload.intentions ?? []) as Array<{
      target_delay_seconds?: number; cue_position_index?: number;
    }>;
    return {
      ongoing_taps: filler.map((entry, index) => (entry.matches_rule ? index : -1)).filter((i) => i >= 0),
      // Half the served intentions are event-based and carry a cue position
      // instead of a delay, so a correct answer has to cover both.
      intention_fires: intentions.map((intention, index) =>
        typeof intention.target_delay_seconds === "number"
          ? { intention_index: index, at_seconds: intention.target_delay_seconds }
          : { intention_index: index, at_filler_index: intention.cue_position_index ?? 0 }),
      completed: true,
    };
  }
  if (activityKey === "dual_task_walk") {
    return {
      serial_answers: (payload.expected_answers ?? []) as number[],
      match_taps: (payload.match_indices ?? []) as number[],
      completed: true,
    };
  }
  if (activityKey === "listen_closely") {
    const mode = typeof payload.mode === "string" ? payload.mode : "single";
    if (mode === "count_compare") {
      const counts: Record<string, number> = {};
      for (const [charKey, timesKey] of [
        ["target_sound_character", "target_event_times"],
        ["second_target_sound_character", "second_target_event_times"],
      ] as const) {
        const character = payload[charKey];
        const times = (payload[timesKey] ?? []) as number[];
        if (typeof character === "string" && times.length) counts[character] = times.length;
      }
      return { counts, completed: true };
    }
    const all = [
      ...((payload.target_event_times ?? []) as number[]),
      ...((payload.second_target_event_times ?? []) as number[]),
    ];
    return { taps_ms: all, completed: true };
  }
  return { completed: true };
}

/** What the legacy clients sent: their own verdict, no trace. */
const selfReportedResponse: JsonObject = {
  accuracy_pct: 100, overall_accuracy_pct: 100, correct: 10, attempted: 10,
  nodes_correct: 10, nodes_total: 10, pm_accuracy_pct: 100, completed: true,
};

const rawDatabaseUrl = process.env.DATABASE_URL;
if (!rawDatabaseUrl) {
  throw new Error("DATABASE_URL is missing. Copy .env.example to .env and set the Supabase Development pooler URL.");
}
const pool = new pg.Pool({ connectionString: normalizeDatabaseUrl(rawDatabaseUrl) });

type StepLog = {
  step_index: number; activity_key: string; area: string; level: number;
  content_item_id: string | null; accuracy_pct: number | null;
};

try {
  const program = brainCoachPrograms.find((candidate) => candidate.key === "memory_and_focus");
  if (!program) throw new Error("memory_and_focus is not defined in the engine");

  const engine = createBrainCoachEngine(pool);

  const member = await engine.storage.getMemberContext(profileId);
  if (!member) throw new Error(`No profile found for ${profileId}`);
  if (!member.hasScreen) throw new Error(`The smoke profile ${profileId} must have has_screen=true`);
  console.log(`member context: ${JSON.stringify(member)}`);

  // Deterministic start. Two things make this repeatable, and both matter:
  //
  // 1. Clear this test profile's prior sessions. The leveller reads the last
  //    four completed steps in an area ACROSS sessions, so leftovers from an
  //    earlier run decide the outcome of this one.
  // 2. Backdate updated_at past the cooldown. storage.setAreaLevel always
  //    writes updated_at = now(), and the leveller refuses to move an area
  //    inside LEVELLER_CONFIG.cooldownMs (seven days). Resetting through
  //    setAreaLevel therefore guarantees "cooldown" and makes a level-movement
  //    check impossible to pass — which is exactly what this script used to do
  //    while claiming to prove levelling.
  await pool.query("delete from public.bc_sessions where profile_id = $1", [profileId]);
  await pool.query(`
    insert into public.bc_member_area_levels(profile_id, area, level, updated_at)
    select $1, a, 2, now() - interval '30 days'
      from unnest(array['memory','words','focus','thinking','calm']) a
    on conflict(profile_id, area)
      do update set level = 2, updated_at = now() - interval '30 days'
  `, [profileId]);

  async function runSession(label: string, selfReportStepIndex: number | null): Promise<StepLog[]> {
    const started = await engine.sessionRunner.startSession(member!, program!, "screen", `phase2b-${label}-${stamp}`);
    if (!started.currentStep) throw new Error("Engine did not create the first step");
    let current = started.currentStep;
    const log: StepLog[] = [];

    for (let stepIndex = 0; stepIndex < program!.slots.length; stepIndex += 1) {
      const payload = current.plan.contentItem?.payload ?? {};
      // Resolve persona names the same way the scorer does, so a correct
      // response can be built without the script knowing the mapping.
      const personaIds = Array.isArray(payload.persona_ids) ? (payload.persona_ids as string[]) : [];
      const assetNames = new Map<string, string>();
      if (personaIds.length) {
        for (const asset of await engine.storage.listContentAssets(personaIds)) {
          const name = asset.labels[`name_${current.plan.contentItem?.language ?? "es"}`] ?? asset.labels.name_en;
          if (typeof name === "string") assetNames.set(asset.id, name);
        }
      }

      const response = stepIndex === selfReportStepIndex
        ? selfReportedResponse
        : correctResponse(current.step.activityKey, payload, assetNames);

      const recorded = await engine.sessionRunner.recordStep(started.session.id, stepIndex, response);
      log.push({
        step_index: stepIndex,
        activity_key: current.step.activityKey,
        area: current.step.area,
        level: current.step.level,
        content_item_id: current.step.contentItemId,
        accuracy_pct: recorded.recordedStep.accuracyPct,
      });
      if (recorded.nextStep) current = recorded.nextStep;
    }

    await engine.sessionRunner.completeSession(started.session.id);
    console.log(`\n${label}: ${JSON.stringify(log, null, 2)}`);
    return log;
  }

  // Sessions one and two: every answer correct, in the real contract.
  // Memory takes two steps a session, so two sessions give the leveller its
  // four-step sample in that area.
  const first = await runSession("correct-1", null);
  const second = await runSession("correct-2", null);
  for (const [label, log] of [["correct-1", first], ["correct-2", second]] as const) {
    const wrong = log.filter((entry) => entry.accuracy_pct !== 100);
    if (wrong.length) {
      throw new Error(`FAIL: ${label} expected every step to score 100 from served content, got ${JSON.stringify(log.map((e) => e.accuracy_pct))}`);
    }
  }

  // The leveller should now have moved memory from 2 to 3.
  const afterLevelUp = await engine.storage.getAreaLevel(profileId, "memory");
  if (afterLevelUp.level !== 3) {
    throw new Error(`FAIL: four memory steps at 100% should raise memory from 2 to 3, got ${afterLevelUp.level}`);
  }
  console.log(`\nmemory level after four steps at 100%: ${afterLevelUp.level}`);

  // Session three: step 0 sends only a self-reported verdict.
  const third = await runSession("self-reported", 0);
  // Either null (the body carried none of the activity's contract) or a real
  // 0 (the contract was scoreable and answered nothing). Never the 100 it
  // asked for, and never anything the leveller would read as success.
  const claimed = third[0]!.accuracy_pct;
  if (claimed !== null && claimed !== 0) {
    throw new Error(`FAIL: a self-reported response scored ${claimed}; it must not be trusted`);
  }
  console.log(`\nself-reported step scored: ${claimed} (claimed 100)`);

  // And the cooldown must hold: no second move for the same area in one day,
  // whatever the third session's accuracy was.
  const afterCooldown = await engine.storage.getAreaLevel(profileId, "memory");
  if (afterCooldown.level !== 3) {
    throw new Error(`FAIL: memory moved again inside the seven-day cooldown, now ${afterCooldown.level}`);
  }
  console.log(`memory level after a third session the same day: ${afterCooldown.level} (cooldown held)`);

  const checks: Record<string, string> = {
    recent_steps: `select st.step_index, st.activity_key, st.area, st.level,
       st.content_item_id is not null as has_item, st.raw_response is not null as has_response,
       st.accuracy_pct, st.score, st.completed
  from bc_sessions s join bc_session_steps st on st.session_id = s.id
 where s.profile_id = '${profileId}'
 order by s.started_at desc, st.step_index limit 6;`,
    area_levels: `select area, level, updated_at from bc_member_area_levels
 where profile_id = '${profileId}' order by area;`,
    enrollment: `select program_key, sessions_completed, state from bc_member_programs
 where profile_id = '${profileId}';`,
    legacy_untouched: `select count(*) as uuid_user_id_columns from information_schema.columns
 where table_schema='public' and column_name='user_id' and data_type='uuid';`,
  };
  for (const [name, query] of Object.entries(checks)) {
    const result = await pool.query(query);
    console.log(`\n${name}: ${JSON.stringify(result.rows)}`);
  }

  console.log("\nPASS: scored from served content, moved a level on it, and rejected a self-reported accuracy.");
} finally {
  await pool.end();
}
