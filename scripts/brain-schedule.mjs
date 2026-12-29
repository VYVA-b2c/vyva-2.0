import assert from "node:assert/strict";
import {
  plan,
  next,
  claim,
  request,
  receiveBrain,
  outcome,
  read,
  owner,
  change,
} from "../server/lib/brainSchedule.mjs";
import {
  generate,
  locales,
  voiceKeys,
  touchKeys,
} from "../server/lib/brainCoach/replenish.mjs";
const now = Date.parse("2027-03-24T11:00Z");
const phone = "+34600000000",
  key = "7".repeat(64),
  route = { phoneId: "sender", digits: "34000000000", line: "line" };
const input = {
  phone,
  language: "en",
  consent: true,
  days: [3],
  time: "21:30",
  start: "2027-03-24",
  end: null,
  mode: "dual",
  channel: "phone",
  games: ["reverse_digits", "number_trails"],
  voiceLevel: 3,
  touchLevel: 2,
  retries: 2,
  delay: 10,
};
const p = plan(input, now);
assert(p);
for (const bad of [
  { days: [0] },
  { end: "2027-02-31" },
  { channel: "whatsapp" },
  { consent: false },
  { games: ["fake"] },
  { delay: 1 },
  { retries: 5 },
  { mode: "touch" },
])
  assert(!plan({ ...input, ...bad }, now));
const due = next(p, now);
assert.equal(due, Date.parse("2027-03-24T20:30Z"));
assert.equal(next(p, due), Date.parse("2027-03-31T19:30Z"));
assert.equal(next({ ...p, end: p.start }, due), null);
assert(next(p, Date.parse("2032-01-01")) > Date.parse("2032-01-01"));
const { state, token } = claim({ ...p, due, attempt: 0 }, due);
assert.match(token, /^bc0311ff22aa[a-f0-9]{52}$/);
const active = { ...state, outcome: "dispatched", conversation: "c" };
const event = {
  type: "call_initiation_failure",
  data: {
    conversation_id: "c",
    agent_id: "a",
    failure_reason: "busy",
    metadata: {
      type: "sip",
      body: { from_number: "+" + route.digits, to_number: phone },
    },
  },
};
const finish = (v, e = event) => outcome(v, e, route, "a", phone, due);
const retry = finish(active);
assert.equal(retry.due, due + 600000);
assert.equal(claim(retry, retry.due).token, null);
assert.equal(finish(retry), undefined);
assert.equal(finish({ ...active, attempted: 2 }).due, state.due);
assert.equal(finish({ ...active, conversation: "other" }), undefined);
assert.equal(
  finish(active, {
    ...event,
    data: { ...event.data, failure_reason: "timeout" },
  }).due,
  state.due,
);
for (const language of locales)
  for (const level of [1, 2, 3, 4, 5])
    for (const k of [...touchKeys, ...voiceKeys]) {
      const item = generate(k, level, language, "session", {
        [k]: Array.from({ length: 50 }, (_, i) => String(i)),
      });
      assert(item.payload || item.prompt);
    }
export async function database(db) {
  const { id } = owner(key, phone);
  let body;
  const send = async (v) => {
    body = v;
    return "wamid.parent";
  };
  assert(await request(db, key, route, phone, p, send, now));
  assert(!(await request(db, key, route, phone, p, send, now)));
  const button = (i) => body.template.components[i].parameters[0].payload;
  const m = {
    from: phone,
    type: "button",
    replyTo: "wamid.parent",
    receivedAt: new Date(now).toISOString(),
    payload: button(1),
  };
  const replies = [];
  const receive = (over = {}, at = now) =>
    receiveBrain(db, key, route, { ...m, ...over }, (t) => replies.push(t), at);
  await receive({ replyTo: "wamid.other" });
  await receive({}, now + 86400001);
  assert.equal((await read(db, id)).active, undefined);
  await receive();
  await receive();
  assert.equal(replies.length, 1);
  assert.equal((await read(db, id)).active.due, due);
  assert(await request(db, key, route, phone, p, send, now + 61000));
  await receive(
    { payload: button(2), receivedAt: new Date(now + 62000).toISOString() },
    now + 62000,
  );
  const before = await read(db, id);
  assert.equal(before.active.due, due);
  await receive(
    {
      type: "text",
      text: "STOP BRAIN",
      receivedAt: new Date(now + 65000).toISOString(),
    },
    now + 65000,
  );
  assert(!(await change(db, id, before, { active: retry })));
  await receive();
  assert.equal((await read(db, id)).active, null);
}
