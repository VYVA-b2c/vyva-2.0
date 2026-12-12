/* eslint-disable @typescript-eslint/no-explicit-any -- manual Development proof wraps one pg connection */
// Real HTTP/engine proof for the controlled Touch Thinking pilot. Every write
// is enclosed in one outer transaction and rolled back after the assertions.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express from "express";
import { rateLimit } from "express-rate-limit";
import type { AddressInfo } from "node:net";
import type { Pool } from "pg";

const projectRef = "atrcywgzhbylcwxzgskt";
const profileHash = "eee6b6e0031b687131f83fff325f0a4a";
const programKey = "touch_thinking_pilot_v1";
const releaseStamp = "ai_assisted_category_sort_review_2026-12-12";
const connection = process.env.DATABASE_URL;

if (!connection || process.env.NODE_ENV !== "development") {
  throw new Error("Touch Thinking proof requires NODE_ENV=development and DEV_DATABASE_URL");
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

function category(attributes: Record<string, unknown>, rule: Record<string, unknown>): string {
  const kind = String(rule.rule);
  if (["color", "shape", "size"].includes(kind)) return String(attributes[kind]);
  const semanticClass = String(attributes.semantic_class);
  if (rule.semantic_group_value === "living") {
    return ["animal", "plant"].includes(semanticClass) ? "living" : "non_living";
  }
  if (rule.semantic_group_value === "food") return semanticClass === "food" ? "food" : "non_food";
  return ["tool", "vehicle", "building", "clothing"].includes(semanticClass) ? "man_made" : "nature";
}

function perfectChoices(step: any) {
  const payload = step.content.payload as { card_ids: string[]; rules: Array<Record<string, unknown>> };
  assert.ok(Array.isArray(payload.card_ids) && payload.card_ids.length > 0);
  assert.ok(Array.isArray(payload.rules) && payload.rules.length === 3);
  const assets = new Map<string, Record<string, unknown>>(
    step.assets.map((asset: any) => [asset.id, asset.attributes]),
  );
  let ruleIndex = 0;
  let consecutive = 0;
  return {
    choices: payload.card_ids.map((cardId, index) => {
      const attributes = assets.get(cardId);
      assert.ok(attributes, `Missing served card asset ${cardId}`);
      const rule = payload.rules[ruleIndex];
      const choice = { card_id: cardId, chosen_category: category(attributes, rule) };
      consecutive += 1;
      if (index < payload.card_ids.length - 1 && consecutive >= Number(rule.switch_after)) {
        ruleIndex = (ruleIndex + 1) % payload.rules.length;
        consecutive = 0;
      }
      return choice;
    }),
  };
}

try {
  await sqlClient.query("begin");
  const profiles = await sqlClient.query("select id from public.profiles where md5(id)=$1", [profileHash]);
  assert.equal(profiles.rowCount, 1, "Approved synthetic profile is missing or ambiguous");
  const member = profiles.rows[0].id as string;
  const enrollment = (await sqlClient.query(`
    select mp.id,mp.sessions_completed
    from public.bc_member_programs mp join public.bc_programs p on p.key=mp.program_key
    where mp.profile_id=$1 and mp.program_key=$2 and mp.state='active' and p.is_active
  `, [member, programKey])).rows;
  assert.equal(enrollment.length, 1, "Approved synthetic pilot enrollment is not exact");
  const completedBefore = Number(enrollment[0].sessions_completed);

  const query = (...args: any[]) => (sqlClient.query as any).apply(sqlClient, args);
  const localClient = {
    query: async (...args: any[]) => {
      if (args[0] === "begin") return query("savepoint touch_thinking_proof");
      if (args[0] === "commit") return query("release savepoint touch_thinking_proof");
      if (args[0] === "rollback") {
        await query("rollback to savepoint touch_thinking_proof");
        return query("release savepoint touch_thinking_proof");
      }
      return query(...args);
    },
    release() {},
  };
  (pool as Pool).query = query as Pool["query"];
  (pool as Pool).connect = (async () => localClient) as unknown as Pool["connect"];

  const app = express();
  app.use(express.json(), rateLimit({ windowMs: 60_000, limit: 20 }), authMiddleware);
  app.use("/api/brain-coach", requireUser, brainCoach);
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve, reject) => {
    if (server!.listening) resolve();
    else { server!.once("listening", resolve); server!.once("error", reject); }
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

  const startBody = { program_key: programKey, mode: "screen", client_result_id: `touch-thinking-proof-${randomUUID()}` };
  const started = await call("/api/brain-coach/sessions", startBody);
  assert.equal(started.session.mode, "screen");
  assert.equal(started.step.activity_key, "category_sort");
  assert.equal(started.step.level, 1);
  assert.equal(started.step.content.content_version, "import-2026-11-29");
  const retry = await call("/api/brain-coach/sessions", startBody);
  assert.equal(retry.session.id, started.session.id, "Start retry was not idempotent");

  const released = await sqlClient.query(`
    select level,language from public.bc_content_items
    where id=$1 and activity_key='category_sort' and is_active and reviewed_by=$2
  `, [started.step.content.id, releaseStamp]);
  assert.equal(released.rowCount, 1, "Engine served content outside the controlled release");
  assert.equal(Number(released.rows[0].level), 1);
  assert.equal(released.rows[0].language, "en");

  const raw = perfectChoices(started.step);
  const recorded = await call(`/api/brain-coach/sessions/${started.session.id}/steps/0`, {
    raw_response: raw,
    accuracy_pct: 0,
    flexibility_pct: 0,
    score: 0,
  });
  assert.equal(Number(recorded.recorded_step.accuracy_pct), 100, "Server did not own Category Sort accuracy");
  assert.equal(recorded.next_step, null);
  const completed = await call(`/api/brain-coach/sessions/${started.session.id}/complete`, {});
  assert.ok(completed.session.completed_at);

  const stored = await sqlClient.query(`
    select accuracy_pct::float8 accuracy_pct,score::float8 score,raw_response
    from public.bc_session_steps where session_id=$1 and step_index=0
  `, [started.session.id]);
  assert.equal(stored.rowCount, 1);
  assert.equal(Number(stored.rows[0].accuracy_pct), 100);
  assert.equal(Number(stored.rows[0].score), 1000);
  assert.deepEqual(Object.keys(stored.rows[0].raw_response).sort(), ["choices"]);
  const completedAfter = Number((await sqlClient.query(
    "select sessions_completed from public.bc_member_programs where id=$1", [enrollment[0].id],
  )).rows[0].sessions_completed);
  assert.equal(completedAfter, completedBefore + 1, "Completion did not advance the enrollment");

  passed = true;
  console.log("Development HTTP proof: Category Sort served 1 controlled English item, resolved all card assets, and scored 100/1000 server-side.");
} finally {
  if (server) await new Promise<void>((resolve) => { server!.close(() => resolve()); server!.closeAllConnections(); });
  pool.query = originalQuery as Pool["query"];
  pool.connect = originalConnect as Pool["connect"];
  try { await sqlClient.query("rollback"); }
  finally { sqlClient.release(); await pool.end(); }
  if (passed) console.log("Synthetic Touch Thinking proof rolled back; no session, score, or enrollment change persisted.");
}
