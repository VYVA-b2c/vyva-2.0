import { trialVoice, reserve, settle } from "../lib/consumerTrial.mjs";
import { pool } from "../db.js";
import { agent as checkin, hash } from "../lib/privateAppointment.mjs";
import { reveal } from "../lib/publicCheckin.mjs";
import { next } from "../lib/brainSchedule.mjs";
import {
  wellnessAgent,
  branch,
  store,
  purpose,
  wellnessPlan,
  approved,
  templateName,
  offer,
  start,
  tapped,
  finish,
  callBody,
  sessionData,
} from "../lib/wellnessSchedule.mjs";
import {
  confirmSchedule,
  inboundSchedule,
  runSchedule,
  key,
  forPhone,
  voice,
  send,
  templates,
  canDeliver,
  updateCall,
} from "./publicBrain.mjs";
import {
  scheduledContactOptedOut,
  liveScheduledRelayKey,
} from "./vyvaHealthScheduledLive.js";
const env = process.env;
function enabled() {
  return (
    env.WELLNESS_SCHEDULE_ENABLED === "true" &&
    key() &&
    env.ELEVENLABS_WELLNESS_SESSION_AGENT_ID === wellnessAgent &&
    env.ELEVENLABS_WELLNESS_SESSION_BRANCH_ID === branch &&
    ![checkin, env.ELEVENLABS_BRAIN_COACH_AGENT_ID].includes(wellnessAgent)
  );
}
const eligible = (c, phone, p, initial = false) =>
  enabled() &&
  canDeliver(c, phone, p, initial, {
    agent: () => wellnessAgent,
    approved,
    templateName,
  });
export function confirmWellness(req, res) {
  if (!enabled()) return res.sendStatus(503);
  return confirmSchedule(req, res, wellnessPlan, eligible, store.request);
}
function matches(c, p) {
  return c && p && c.route.line === p.line && c.route.phoneId === p.sender;
}
async function current(id, p) {
  const v = (await store.read(pool, id))?.active;
  return enabled() && v?.call === p.call && v.session === p.session;
}
async function dial(id, c, phone, p, deadline) {
  if (!(await current(id, p)) || Date.now() >= deadline) return;
  const body = callBody(p, c.route, phone);
  const clientData = body.conversation_initiation_client_data;
  const fitTrialSession = (limit) => {
    const variables = clientData.dynamic_variables;
    const duration = Math.min(variables.duration_seconds, limit - 60);
    if (duration < 60) return false;
    variables.duration_seconds = duration;
    return true;
  };
  if (!await trialVoice(pool, {...p, branchId: branch}, phone, p.call, wellnessAgent,
      undefined, clientData, fitTrialSession) ||
      (p.trial && (Date.now() >= deadline || !await current(id,p)))) return;
  const result = await voice(
    "sip-trunk/outbound-call",
    body,
  );
  if (result.success !== true || !result.conversation_id)
    throw Error("Missing voice receipt");
  await updateCall(
    id,
    p.call,
    (v) => ({
      ...v,
      conversation: result.conversation_id,
      outcome: "dispatched",
    }),
    store,
  );
}
async function notify(id, c, phone, old, p, deadline) {
  const { state, body } = offer(p, phone, Date.now(), c.route, c.key);
  if (!(await store.change(pool, id, old, { ...old, active: state })))
    return false;
  if (!(await current(id, state)) || Date.now() >= deadline) return true;
  if (!await reserve(pool,state,phone,"wellness:"+state.call+":"+state.ticket)) return;
  const receipt = await send(c, body);
  await updateCall(
    id,
    state.call,
    (v) => ({ ...v, message: hash(receipt), outcome: "sent" }),
    store,
  );
  return true;
}
async function deliver({ id, metadata: old }) {
  const p = old.active,
    now = Date.now(),
    phone = reveal(key(), p.number),
    c = forPhone(phone);
  if (!matches(c, p) || store.owner(c.key, phone).id !== id) return;
  if (now >= p.due + 120000) {
    await store.change(pool, id, old, {
      ...old,
      active: { ...p, due: next(p, now), attempt: 0, outcome: "expired" },
    });
    return;
  }
  if (!(await eligible(c, phone, p))) throw Error("Wellness unavailable");
  const state = start(p, now);
  if (p.channel === "whatsapp")
    return notify(id, c, phone, old, state, p.due + 120000);
  if (await store.change(pool, id, old, { ...old, active: state }))
    await dial(id, c, phone, state, p.due + 120000);
}
export async function runWellness() {
  if (!enabled()) return;
  await runSchedule(purpose, deliver);
}
export async function inboundWellness(payload, secret, handled) {
  if (!key()) return;
  return inboundSchedule(
    payload,
    secret,
    handled,
    async (db, key, route, m, reply) => {
      if (!m.payload?.startsWith("wellness:call:")) {
        if (m.payload?.startsWith("wellness:") && !enabled()) return true;
        return store.receive(db, key, route, m, reply);
      }
      if (!enabled()) return true;
      const { id } = store.owner(key, m.from),
        c = forPhone(m.from);
      for (let i = 0; i < 4; i++) {
        const old = await store.read(db, id),
          p = old?.active;
        if (
          !matches(c, p) ||
          !tapped(p, m, route, Date.now()) ||
          !(await eligible(c, m.from, p))
        )
          return true;
        const state = tapped(p, m, route, Date.now());
        if (!state) return true;
        if (!(await store.change(db, id, old, { ...old, active: state })))
          continue;
        await dial(id, c, m.from, state, state.expires);
        return true;
      }
      throw Error("Concurrent Wellness callback");
    },
  );
}
// Consume even unrecognised app conversations for this agent before review ingestion.
export async function finishWellness(event) {
  const d = event?.data;
  if (d?.agent_id !== wellnessAgent) return false;
  if (!enabled() || !d.conversation_id) return true;
  const phone =
    d.metadata?.phone_call?.external_number ?? d.metadata?.body?.to_number;
  if (typeof phone !== "string") return true;
  const c = forPhone(phone);
  if (!c) return true;
  const { id } = store.owner(c.key, phone);
  for (let i = 0; i < 5; i++) {
    const old = await store.read(pool, id),
      p = old?.active;
    if (!matches(c, p)) return true;
    const state = finish(p, event, c.route, phone, Date.now());
    if (!state) return true;
    await settle(pool,p,event.type === "call_initiation_failure" ? 0 : d.metadata?.call_duration_secs);
    if (state.linkPending) {
      const relay = liveScheduledRelayKey();
      if (
        relay &&
        env.META_VYVA_HEALTH_SEND_ENABLED &&
        ["true", "1"].includes(env.META_VYVA_HEALTH_SEND_ENABLED) &&
        !(await scheduledContactOptedOut(relay, phone)) &&
        (await templates(c, templateName(p))).filter((t) => approved(t, p, c.route))
          .length === 1
      ) {
        if (!(await notify(id, c, phone, old, state, Date.now() + 120000)))
          continue;
        return true;
      }
      state.linkPending = false;
    }
    if (await store.change(pool, id, old, { ...old, active: state }))
      return true;
  }
  throw Error("Concurrent Wellness event");
}
export async function playWellness(req, res) {
  res.set("Cache-Control", "private, no-store");
  const token = req.body?.ticket;
  if (
    !enabled() ||
    typeof token !== "string" ||
    !/^acad52[a-f0-9]{58}$/.test(token)
  )
    return res.sendStatus(400);
  const { rows } = await pool.query(
    "select id,metadata from communications_log where purpose=$1 and metadata->'active'->>'ticket'=$2 and (metadata->'active'->>'expires')::bigint>$3 limit 2",
    [purpose, hash(token), Date.now()],
  );
  if (rows.length !== 1) return res.sendStatus(410);
  const { id, metadata: old } = rows[0],
    p = old.active;
  if (
    Date.now() >= p.expires ||
    !(await store.change(pool, id, old, {
      ...old,
      active: { ...p, ticket: null },
    }))
  )
    return res.sendStatus(410);
  return res.json(sessionData(p));
}
