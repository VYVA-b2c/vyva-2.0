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
const expectedSlots = [
  {
    activityKey: "reverse_digits",
    contentVersion: "2026-12-04.6-uk-editorial",
    contentItemIds: [
      "11fd89a4-fe91-45df-8743-7b3f682292b5",
      "1db25521-c213-422a-a69f-abb2130c9440",
      "a8a4aa33-8864-4cfb-8a34-f29f9db2cb8c",
      "fdc93aaa-fe1f-46c3-a51e-6063111df184",
      "74399f04-e676-4962-aa42-7f14e3f459ac",
      "b852bcf4-b2cf-4e01-9924-c277533a209d",
      "e0384e64-c324-461b-946e-81273a7aebef",
      "6d7f0c40-cd40-4cf1-a6c4-3e0cde18a68f",
      "7780ab2c-f51a-4783-879e-9775f5b67bda",
      "c6009893-576f-42cd-95c1-f899fd8c58b9",
    ],
  },
  {
    activityKey: "immediate_story_recall",
    contentVersion: "2026-12-04.6-uk-editorial",
    contentItemIds: [
      "05059e0e-f873-48b5-8f16-e0a97a86e010",
      "2ff5a1f9-4971-4b26-9ac5-c1d60c11a9f1",
      "33a3db12-29e2-4e76-87c0-046d7651e4fd",
      "7a70ff48-d3ba-485b-a67e-9a6100751e2b",
      "5f49dba7-7008-4dd1-a00a-b73ea4e9eb20",
      "5a1029c9-4330-42d4-838b-0baa087cf2df",
      "4cf230cc-3632-40f6-875c-e638c0d8208e",
      "ee7c6c19-f2af-4341-9885-ad6e072284c1",
      "840ea6a8-9e40-43e2-ab91-022f7a8e6083",
      "60baa39e-6490-4698-9424-3b99f1aef372",
    ],
  },
] as const;
const expectedPins = expectedSlots.flatMap(slot => [...slot.contentItemIds]);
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
  const gate = (await pool.query(`select mp.program_key, p.slots,
      (select count(*)::int from public.bc_member_programs where program_key=mp.program_key and state='active') all_enrollments
    from public.bc_member_programs mp
    join public.bc_programs p on p.key=mp.program_key and p.is_active=true
    where mp.profile_id=$1 and mp.state='active'
      and jsonb_path_exists(p.slots, '$[*] ? (@.deliveryMode == "voice")')
    order by mp.started_at desc limit 1`, [member])).rows[0];
  assert.ok(gate, "Synthetic member requires one active versioned Voice assignment");
  assert.equal(gate.all_enrollments, 1);
  assert.ok(Array.isArray(gate.slots), "Controlled pilot requires one active versioned program");
  const voiceSlots = gate.slots.filter((candidate: any) => candidate.deliveryMode === "voice");
  assert.equal(voiceSlots.length, expectedSlots.length);
  for (const expected of expectedSlots) {
    const slot = voiceSlots.find((candidate: any) => candidate.activityKey === expected.activityKey);
    assert.ok(slot, `Missing ${expected.activityKey} slot`);
    assert.equal(slot.kind, "activity");
    assert.equal(slot.deliveryMode, "voice");
    assert.equal(slot.level, 1);
    assert.equal(slot.contentVersion, expected.contentVersion);
    assert.deepEqual([...slot.contentItemIds].sort(), [...expected.contentItemIds].sort());
  }
  const configuredPins = voiceSlots.flatMap((slot: any) => slot.contentItemIds);
  assert.deepEqual([...configuredPins].sort(), [...expectedPins].sort());
  const program = String(gate.program_key);

  const releasedPins = (await pool.query(`select c.id::text id,c.activity_key,c.content_version,c.level,c.language
      from unnest($1::uuid[]) as pin(id)
      join public.bc_content_items c on c.id=pin.id
      join public.bc_activities a on a.key=c.activity_key
      join bc_editorial.voice_practice_items i on i.id::text=c.payload->>'editorial_item_id'
        and i.activity_key=c.activity_key and i.version=c.content_version and i.engine_level=c.level
      where c.is_active=true and a.is_active=true and a.voice_capable=true and a.needs_screen=false
        and c.language in ('en-GB','en') and i.delivery_mode='voice' and i.locale='en-GB'
        and ((i.scorer_key in ('ordered_tokens','spoken_count','accepted_phrase') and i.max_points=1)
          or (i.scorer_key='role_responses' and i.scorer_version=3))`, [expectedPins])).rows;
  assert.equal(releasedPins.length, expectedPins.length, "Every pinned item must remain actively released and scoreable");
  for (const expected of expectedSlots) {
    for (const id of expected.contentItemIds) {
      const released = releasedPins.find((candidate: any) => candidate.id === id);
      assert.ok(released, `Pinned item ${id} is not eligible`);
      assert.equal(released.activity_key, expected.activityKey);
      assert.equal(released.content_version, expected.contentVersion);
      assert.equal(released.level, 1);
    }
  }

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
  const servedPins = new Set<string>();
  while (step) {
    assert.ok(expectedPins.includes(step.content.id), "Voice session served content outside the controlled pilot");
    servedPins.add(step.content.id);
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
  assert.equal(servedPins.size, expectedSlots.length);

  const after = await call(caregiverPath, undefined, caregiver);
  assert.equal(after.total.voice, before.total.voice + 1);
  assert.equal(after.total.completed, before.total.completed + 1);
  const proof = (await pool.query(`select
    (select count(*)::int from public.bc_session_steps where session_id=$1 and completed) steps,
    (select count(*)::int from public.bc_session_events where session_id=$1 and event_key like 'client:%') client_events,
    not exists(select 1 from public.bc_session_steps where session_id=$1 and raw_response ?| array['answer','answers','transcript','audio','points']) safe_storage`, [sessionId])).rows[0];
  assert.deepEqual(proof, { steps: 2, client_events: 5, safe_storage: true });
  console.log(JSON.stringify({ session_id: sessionId, profile_id: member, program_key: program, pinned_content_ids: expectedPins, caregiver_voice_sessions: after.total.voice, completed_steps: 2, client_events: 5 }));
} catch (error) {
  if (sessionId) {
    try { await pool.query("update public.bc_sessions set abandoned=true where id=$1 and profile_id=$2 and completed_at is null", [sessionId, member]); } catch { /* preserve original failure */ }
  }
  throw error;
} finally {
  if (server) await new Promise<void>(resolve => { server!.close(() => resolve()); server!.closeAllConnections(); });
  await pool.end();
}
