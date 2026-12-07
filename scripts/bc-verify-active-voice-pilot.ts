/* eslint-disable @typescript-eslint/no-explicit-any -- manual script reading untyped JSON from the server under test */
// Persistent synthetic verification for the explicitly approved Development pilot.
// It refuses every database except the approved Supabase project and never uses real member data.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express from "express";
import type { AddressInfo } from "node:net";

const ref = "atrcywgzhbylcwxzgskt";
const member = "dev-synthetic-voice-practice-v1";
const caregiver = "dev-synthetic-voice-caregiver-v1";
const program = "dev_voice_practice_rehearsal_v1";
const connection = process.env.DATABASE_URL;
if (process.env.NODE_ENV !== "development" || process.env.PERSISTENT_VOICE_PILOT !== "true" || !connection) {
  throw Error("Persistent pilot verification requires explicit Development opt-in");
}
const database = new URL(connection);
const approved = database.hostname === `db.${ref}.supabase.co` ||
  (database.hostname.endsWith(".pooler.supabase.com") && decodeURIComponent(database.username).endsWith(`.${ref}`));
if (!approved) throw Error("Refusing any database except the approved Development project");

process.env.JWT_SECRET ??= randomUUID();
const { pool } = await import("../server/db.js");
const { authMiddleware, requireUser } = await import("../server/middleware/auth.js");
const { default: brainCoach } = await import("../server/routes/brainCoach.js");
const { default: caregiverBrainCoach } = await import("../server/routes/caregiverBrainCoach.js");
let server: ReturnType<express.Express["listen"]> | undefined;
let sessionId: string | undefined;
try {
  const gate = (await pool.query(`select
    (select count(*)::int from public.bc_member_programs where profile_id=$1 and program_key=$2 and state='active') enrollment,
    (select count(*)::int from public.bc_member_programs where program_key=$2 and state='active') all_enrollments,
    (select count(*)::int from public.bc_content_items where is_active and activity_key in ('reverse_digits','immediate_story_recall')) releases`, [member, program])).rows[0];
  assert.deepEqual(gate, { enrollment: 1, all_enrollments: 1, releases: 4 });

  const app = express();
  app.use(express.json(), authMiddleware);
  app.use("/api/brain-coach", requireUser, brainCoach);
  app.use("/api/caregiver/brain-coach", caregiverBrainCoach);
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve, reject) => {
    if (server!.listening) resolve();
    else { server!.once("listening", resolve); server!.once("error", reject); }
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (path: string, body?: unknown, actor = member, wanted = 200): Promise<any> => {
    const response = await fetch(base + path, {
      method: body === undefined ? "GET" : "POST",
      headers: { "x-user-id": actor, "Content-Type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(15_000),
    });
    const result = await response.json() as any;
    assert.equal(response.status, wanted, `${path}: ${String(result.error ?? "unexpected status")}`);
    return result;
  };

  const caregiverPath = `/api/caregiver/brain-coach/${member}/voice-practice`;
  const before = await call(caregiverPath, undefined, caregiver);
  const started = await call("/api/brain-coach/sessions", {
    mode: "voice", device_type: "web", program_key: program, client_result_id: randomUUID(),
  });
  sessionId = started.session.id;
  const sessionPath = `/api/brain-coach/sessions/${sessionId}`;
  for (const type of ["listening", "answering", "transcription_failed", "disconnected", "reconnected"]) {
    await call(`${sessionPath}/events`, { type, step_index: 0, client_event_id: randomUUID() }, member, 202);
  }

  let step = started.step;
  while (step) {
    const source = (await pool.query(`select i.scorer_key,i.answer_key from public.bc_content_items c
      join bc_editorial.voice_practice_items i on i.id::text=c.payload->>'editorial_item_id'
      where c.id=$1 and c.is_active=true`, [step.content.id])).rows[0];
    assert.ok(source, "Served item must remain actively released");
    const raw = source.scorer_key === "role_responses"
      ? { answers: Object.fromEntries(source.answer_key.details.map((d: any) => [d.id, d.variants[0]])) }
      : { answer: source.answer_key.sequence.join("") };
    await call(`${sessionPath}/steps/${step.step_index}`, { raw_response: raw });
    const recorded = await call(`${sessionPath}/steps/${step.step_index}/details`, { raw_response: raw });
    step = recorded.next_step;
  }
  await call(`${sessionPath}/complete`, {});

  const after = await call(caregiverPath, undefined, caregiver);
  assert.equal(after.total.voice, before.total.voice + 1);
  assert.equal(after.total.completed, before.total.completed + 1);
  const proof = (await pool.query(`select
    (select count(*)::int from public.bc_session_steps where session_id=$1 and completed) steps,
    (select count(*)::int from public.bc_session_events where session_id=$1 and event_key like 'client:%') client_events,
    not exists(select 1 from public.bc_session_steps where session_id=$1 and raw_response ?| array['answer','answers','transcript','audio','points']) safe_storage`, [sessionId])).rows[0];
  assert.deepEqual(proof, { steps: 2, client_events: 5, safe_storage: true });
  console.log(JSON.stringify({ session_id: sessionId, profile_id: member, program_key: program, caregiver_voice_sessions: after.total.voice, completed_steps: 2, client_events: 5 }));
} catch (error) {
  if (sessionId) {
    try { await pool.query("update public.bc_sessions set abandoned=true where id=$1 and profile_id=$2 and completed_at is null", [sessionId, member]); } catch { /* preserve original failure */ }
  }
  throw error;
} finally {
  if (server) await new Promise<void>(resolve => { server!.close(() => resolve()); server!.closeAllConnections(); });
  await pool.end();
}
