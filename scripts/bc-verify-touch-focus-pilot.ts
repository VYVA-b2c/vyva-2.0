/* eslint-disable @typescript-eslint/no-explicit-any -- manual Development proof wraps one pg connection */
// Real HTTP/engine proof for the controlled Touch Focus pilot. Every write is
// enclosed in one outer transaction and rolled back after the assertions.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express from "express";
import { rateLimit } from "express-rate-limit";
import type { AddressInfo } from "node:net";
import type { Pool } from "pg";

const projectRef = "atrcywgzhbylcwxzgskt";
const profileHash = "eee6b6e0031b687131f83fff325f0a4a";
const programKey = "touch_focus_pilot_v1";
const releaseStamp = "ai_assisted_controlled_release_2026-12-12";
const expectedActivities = ["number_trails", "dual_task_walk", "listen_closely"] as const;
const connection = process.env.DATABASE_URL;

if (!connection || process.env.NODE_ENV !== "development") {
  throw new Error("Touch Focus proof requires NODE_ENV=development and DEV_DATABASE_URL");
}
const databaseUrl = new URL(connection);
const directHost = databaseUrl.hostname === `db.${projectRef}.supabase.co`;
const poolerHost = databaseUrl.hostname.endsWith(".pooler.supabase.com")
  && decodeURIComponent(databaseUrl.username).endsWith(`.${projectRef}`);
if (!directHost && !poolerHost) {
  throw new Error("Refusing to run against any database other than the approved Development project");
}

process.env.JWT_SECRET ??= randomUUID();
const { pool } = await import("../server/db.js");
const { authMiddleware, requireUser } = await import("../server/middleware/auth.js");
const { default: brainCoach } = await import("../server/routes/brainCoach.js");
const sqlClient = await pool.connect();
const originalQuery = pool.query.bind(pool);
const originalConnect = pool.connect.bind(pool);
let server: ReturnType<express.Express["listen"]> | undefined;
let passed = false;

function numbers(value: unknown): number[] {
  assert.ok(Array.isArray(value) && value.every((entry) => typeof entry === "number"));
  return value;
}

function rawTrace(activityKey: string, payload: Record<string, unknown>) {
  if (activityKey === "number_trails") {
    assert.ok(Array.isArray(payload.nodes) && payload.nodes.length > 0);
    return { taps: payload.nodes.map((_, index) => index), completion_time_ms: 1 };
  }
  if (activityKey === "dual_task_walk") {
    return {
      serial_answers: numbers(payload.expected_answers),
      match_taps: numbers(payload.match_indices),
    };
  }
  if (activityKey === "listen_closely") {
    const first = numbers(payload.target_event_times);
    const second = Array.isArray(payload.second_target_event_times)
      ? numbers(payload.second_target_event_times)
      : [];
    if (payload.mode === "count_compare") {
      assert.equal(typeof payload.target_sound_character, "string");
      assert.equal(typeof payload.second_target_sound_character, "string");
      return {
        counts: {
          [payload.target_sound_character]: first.length,
          [payload.second_target_sound_character]: second.length,
        },
      };
    }
    return { taps_ms: [...first, ...second].sort((a, b) => a - b) };
  }
  throw new Error(`Unexpected pilot activity ${activityKey}`);
}

try {
  await sqlClient.query("begin");
  const profiles = await sqlClient.query("select id from public.profiles where md5(id)=$1", [profileHash]);
  assert.equal(profiles.rowCount, 1, "Approved synthetic profile is missing or ambiguous");
  const member = profiles.rows[0].id as string;
  const enrollment = (await sqlClient.query(`
    select mp.id,mp.sessions_completed
      from public.bc_member_programs mp
      join public.bc_programs p on p.key=mp.program_key
     where mp.profile_id=$1 and mp.program_key=$2 and mp.state='active' and p.is_active=true
  `, [member, programKey])).rows;
  assert.equal(enrollment.length, 1, "Approved synthetic pilot enrollment is not exact");
  const completedBefore = Number(enrollment[0].sessions_completed);

  const query = (...args: any[]) => (sqlClient.query as any).apply(sqlClient, args);
  const localClient = {
    query: async (...args: any[]) => {
      if (args[0] === "begin") return query("savepoint touch_focus_proof");
      if (args[0] === "commit") return query("release savepoint touch_focus_proof");
      if (args[0] === "rollback") {
        await query("rollback to savepoint touch_focus_proof");
        return query("release savepoint touch_focus_proof");
      }
      return query(...args);
    },
    release() {},
  };
  (pool as Pool).query = query as Pool["query"];
  (pool as Pool).connect = (async () => localClient) as unknown as Pool["connect"];

  const app = express();
  const proofLimiter = rateLimit({ windowMs: 60_000, limit: 30 });
  app.use(express.json(), proofLimiter, authMiddleware);
  app.use("/api/brain-coach", requireUser, brainCoach);
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve, reject) => {
    if (server!.listening) resolve();
    else {
      server!.once("listening", resolve);
      server!.once("error", reject);
    }
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (path: string, body?: unknown, wanted = 200) => {
    const response = await fetch(base + path, {
      method: body === undefined ? "GET" : "POST",
      headers: { "x-user-id": member, "Content-Type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(15_000),
    });
    const result = await response.json() as any;
    assert.equal(response.status, wanted, `Unexpected status from ${path} (${String(result.error ?? "")})`);
    return result;
  };

  const startBody = {
    program_key: programKey,
    mode: "screen",
    client_result_id: `touch-focus-proof-${randomUUID()}`,
  };
  const started = await call("/api/brain-coach/sessions", startBody);
  assert.equal(started.session.mode, "screen");
  assert.equal(started.step.activity_key, expectedActivities[0]);
  const retry = await call("/api/brain-coach/sessions", startBody);
  assert.equal(retry.session.id, started.session.id, "Start retry was not idempotent");

  const sessionId = started.session.id as string;
  let step = started.step;
  for (let index = 0; index < expectedActivities.length; index += 1) {
    const activityKey = expectedActivities[index];
    assert.equal(step.step_index, index);
    assert.equal(step.activity_key, activityKey);
    assert.equal(step.level, 1);
    assert.equal(step.content.content_version, "import-2026-11-29");

    const released = (await sqlClient.query(`
      select c.activity_key,c.level,c.language
        from public.bc_content_items c
       where c.id=$1 and c.is_active and c.reviewed_by=$2
    `, [step.content.id, releaseStamp])).rows;
    assert.equal(released.length, 1, "Engine served content outside the controlled release");
    assert.equal(released[0].activity_key, activityKey);
    assert.equal(Number(released[0].level), 1);
    if (activityKey === "listen_closely") assert.equal(released[0].language, null);
    else assert.equal(released[0].language, "en");

    const recorded = await call(`/api/brain-coach/sessions/${sessionId}/steps/${index}`, {
      raw_response: rawTrace(activityKey, step.content.payload),
      accuracy_pct: 0,
      score: 0,
    });
    assert.equal(Number(recorded.recorded_step.accuracy_pct), 100, "Server did not own the score");
    assert.equal(recorded.recorded_step.completed, true);
    if (index + 1 < expectedActivities.length) {
      assert.equal(recorded.next_step.activity_key, expectedActivities[index + 1]);
      step = recorded.next_step;
    } else assert.equal(recorded.next_step, null);
  }

  const completed = await call(`/api/brain-coach/sessions/${sessionId}/complete`, {});
  assert.ok(completed.session.completed_at);
  const stored = await sqlClient.query(`
    select st.step_index,st.activity_key,st.accuracy_pct::float8 accuracy_pct,
           st.content_item_id,st.raw_response
      from public.bc_session_steps st
     where st.session_id=$1 order by st.step_index
  `, [sessionId]);
  assert.equal(stored.rowCount, 3);
  assert.deepEqual(stored.rows.map((row) => row.activity_key), [...expectedActivities]);
  assert.deepEqual(stored.rows.map((row) => Number(row.accuracy_pct)), [100, 100, 100]);
  assert.equal(new Set(stored.rows.map((row) => row.content_item_id)).size, 3);
  const rawKeys = stored.rows.map((row) => Object.keys(row.raw_response).sort());
  assert.deepEqual(rawKeys[0], ["completion_time_ms", "taps"]);
  assert.deepEqual(rawKeys[1], ["match_taps", "serial_answers"]);
  assert.ok(
    JSON.stringify(rawKeys[2]) === JSON.stringify(["counts"])
      || JSON.stringify(rawKeys[2]) === JSON.stringify(["taps_ms"]),
    "Listen Closely stored an unexpected response shape",
  );
  const completedAfter = Number((await sqlClient.query(
    "select sessions_completed from public.bc_member_programs where id=$1",
    [enrollment[0].id],
  )).rows[0].sessions_completed);
  assert.equal(completedAfter, completedBefore + 1, "Completion did not advance the enrollment");

  passed = true;
  console.log("Development HTTP proof: Touch Focus served number_trails, dual_task_walk, listen_closely; all three scored 100 server-side; completion advanced the synthetic enrollment.");
} finally {
  if (server) {
    await new Promise<void>((resolve) => {
      server!.close(() => resolve());
      server!.closeAllConnections();
    });
  }
  pool.query = originalQuery as Pool["query"];
  pool.connect = originalConnect as Pool["connect"];
  try { await sqlClient.query("rollback"); }
  finally {
    sqlClient.release();
    await pool.end();
  }
  if (passed) console.log("Synthetic Touch Focus proof rolled back; no session, score, or enrollment change persisted.");
}
