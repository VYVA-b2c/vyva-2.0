import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { randomBytes } from "node:crypto";
import { manage } from "../server/lib/manageCheckin.mjs";
import { agent } from "../server/lib/privateAppointment.mjs";
import { createHmac } from "node:crypto";
import {
  purpose,
  reveal,
  nextDue,
  finish,
} from "../server/lib/publicCheckin.mjs";
import { recordMood, purgeMood, recent } from "../server/lib/checkinMood.mjs";
const db = new PGlite(),
  key = randomBytes(32).toString("hex"),
  root = randomBytes(32).toString("hex"),
  header = createHmac("sha256", root)
    .update("checkin-voice-v1:a")
    .digest("hex");
await db.exec(
  "create table communications_log(id text primary key,purpose text,metadata jsonb)",
);
const now = Date.parse("2032-03-27T09:00Z");
const p = {
  phase: "active",
  consent: true,
  call: "a",
  conversation: "c",
  outcome: "dispatched",
  toolStarted: now,
  days: [7],
  time: "11:00",
  due: now + 3600000,
  attempted: 1,
  retries: 3,
};
await db.query("insert into communications_log values('one',$1,$2)", [
  purpose,
  JSON.stringify(p),
]);
const state = async () =>
  (await db.query("select metadata from communications_log")).rows[0].metadata;
const tool = (action, args = {}, t = now) =>
  manage(
    db,
    key,
    header,
    {
      appointment_id: "a",
      conversation_id: "c",
      request_id: action,
      action,
      ...args,
    },
    t,
  );
delete process.env.CHECKIN_VOICE_CHANGES_ENABLED;
assert((await tool("stop_all")).error);
process.env.CHECKIN_VOICE_TOOL_SECRET = root;
process.env.CHECKIN_VOICE_CHANGES_ENABLED = "true";
assert((await tool("stop_all", { conversation_id: "other" })).error);
assert((await tool("get_schedule", { appointment_id: "other" })).error);
assert((await tool("get_schedule", { phone: "fake" })).error);
assert((await tool("get_schedule", {}, now + 900000)).error);
assert.equal(
  (await tool("change_schedule", { days: [7], time: "25:80" })).nearest.time,
  "20:59",
);
assert.equal(
  (await tool("change_schedule", { days: [7], time: "03:00" })).nearest.time,
  "08:00",
);
for (let i = 0; i < 2; i++)
  assert.equal(
    (await tool("change_schedule", { days: [6, 7], time: "08:00" })).next,
    "2032-03-28T06:00:00.000Z",
  );
assert.equal((await state()).changeLog.length, 1);
assert.equal(
  new Date(
    nextDue({ days: [7], time: "02:30" }, Date.parse("2032-10-30T12:00Z")),
  ).toISOString(),
  "2032-10-31T00:30:00.000Z",
);
assert((await tool("pause_until", { date: "2033-01-01" })).error);
assert.equal(
  (await tool("pause_until", { date: "2032-04-04" })).next,
  "2032-04-04T06:00:00.000Z",
);
await tool("update_topics", {
  add: ["lecture", "musique"],
  avoid: ["lecture"],
});
assert.deepEqual(JSON.parse(reveal(key, (await state()).choices)).topics, [
  "musique",
]);
assert.equal((await state()).changedCall, "a");
for (let i = 0; i < 2; i++)
  assert(
    (await tool("stop_all", { request_id: null, time: "invalid" })).stopped,
  );
assert(!(await state()).due);
process.env.CHECKIN_MOOD_ENABLED = "true";
let reads = 0;
for (const mood of [false, true]) {
  await db.query("update communications_log set metadata=$1", [
    JSON.stringify({ ...p, mood, outcome: "done" }),
  ]);
  for (let i = 0; i < 2; i++)
    await recordMood(
      db,
      key,
      "one",
      "c",
      async () => {
        reads++;
        return { overall_label: "negative", num_scored_user_turns: 6 };
      },
      now,
    );
  assert.equal(reads, Number(mood));
}
assert.deepEqual(recent(await state(), key, now), [
  { label: "low", date: now },
]);
await purgeMood(db, key, now + 30 * 86400000);
assert(!(await state()).moodData);
const phone = "synthetic",
  id = createHmac("sha256", key)
    .update(purpose + phone)
    .digest("hex")
    .slice(0, 32)
    .replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, "$1-$2-$3-$4-$5");
await db.query("update communications_log set id=$1,metadata=$2", [
  id,
  JSON.stringify({ ...p, delay: 10 }),
]);
const next = (await tool("change_schedule", { days: [7], time: "13:00" })).next;
await finish(
  db,
  key,
  { digits: "mock" },
  {
    type: "call_initiation_failure",
    data: {
      conversation_id: "c",
      agent_id: agent,
      failure_reason: "busy",
      metadata: {
        type: "sip",
        body: { from_number: "+mock", to_number: phone },
      },
    },
  },
  now,
);
assert.equal((await state()).outcome, "failed");
assert.equal(new Date((await state()).due).toISOString(), next);
assert((await tool("get_schedule")).error);
import { collectTone } from "../server/lib/checkinMood.mjs";
import { appointmentCredential } from "../server/lib/checkinCredential.mjs";
assert(
  appointmentCredential("a") === header &&
    appointmentCredential("b") !== header,
);
process.env.CHECKIN_MEMORY_ENABLED = "true";
let calls = 0;
for (const mood of [false, true]) {
  await db.query("update communications_log set metadata=$1", [
    JSON.stringify({
      ...p,
      mood,
      claim: now,
      outcome: "done",
      tonePending: "c",
    }),
  ]);
  const mock = async (url) => {
    calls++;
    assert.equal(new URL(url).searchParams.get("summary_mode"), "exclude");
    const hit = {
      agent_id: "test",
      conversation_id: "c",
      direction: "outbound",
      status: "done",
      sentiment_analysis: {
        overall_label: "negative",
        num_scored_user_turns: 5,
      },
    };
    return {
      ok: true,
      json: async () => ({
        conversations: [
          {
            ...hit,
            conversation_id: "another",
            sentiment_analysis: {
              overall_label: "positive",
              num_scored_user_turns: 7,
            },
          },
          hit,
        ],
      }),
    };
  };
  await collectTone(db, key, "test", "mock", mock, now);
  await collectTone(db, key, "test", "mock", mock, now);
  assert.equal(calls, Number(mood));
  assert.equal(
    recent(await state(), key, now)[0]?.label,
    mood ? "low" : undefined,
  );
}
await db.close();
