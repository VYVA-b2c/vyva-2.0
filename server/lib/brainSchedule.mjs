import { keepSchedule, trialUnavailable, activateTrial } from "./consumerTrial.mjs";
import { createHmac, randomUUID, randomBytes } from "node:crypto";
import { voiceKeys, touchKeys } from "./brainCoach/replenish.mjs";
import { nextDue, inviteBody, protect, reveal } from "./publicCheckin.mjs";
import { hash } from "./privateAppointment.mjs";

import { validZone, localDay } from "./scheduleZone.mjs";
const greetingName = (value) => {
  if (typeof value !== "string") return "";
  const name = value.normalize("NFC").trim();
  return name.length <= 40 && /^\p{L}[\p{L}\p{M} '’\-]*$/u.test(name) ? name : "";
};
export function scheduledBrainFirstName(schedule, key) {
  try {
    return schedule.sealedFirstName ? greetingName(reveal(key, schedule.sealedFirstName)) : "";
  } catch {
    return "";
  }
}
const valid = (s) =>
  typeof s === "string" &&
  /^20\d\d-\d\d-\d\d$/.test(s) &&
  Number.isFinite(Date.parse(s)) &&
  new Date(s).toISOString().startsWith(s);
export function next(p, now) {
  const at = nextDue(p, now);
  return p.end && localDay(at, p.timeZone) > p.end ? null : at;
}
export function plan(b, now = Date.now(), catalog = { voiceKeys, touchKeys }) {
  const { voiceKeys, touchKeys } = catalog;
  if (
    !b ||
    b.consent !== true ||
    typeof b.phone !== "string" ||
    !/^\+(34[6789]|33[1-9])\d{8}$/.test(b.phone)
  )
    return;
  const {
    language,
    channel,
    days,
    time,
    start,
    end,
    mode,
    games,
    voiceLevel,
    touchLevel,
    retries,
    delay,
  } = b;
  if (
    !["en", "fr", "es", "de", "pt"].includes(language) ||
    !["phone", "whatsapp"].includes(channel) ||
    !["voice", "touch", "dual"].includes(mode) ||
    !Array.isArray(days) ||
    !days.length ||
    days.length > 7 ||
    days.some((n) => !Number.isInteger(n) || n < 1 || n > 7) ||
    new Set(days).size !== days.length ||
    typeof time !== "string" ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) ||
    !valid(start) ||
    (b.timeZone !== undefined && !validZone(b.timeZone)) ||
    start < localDay(now, b.timeZone) ||
    (end !== null && (!valid(end) || end < start)) ||
    !Array.isArray(games) ||
    !games.length ||
    games.length > 20 ||
    new Set(games).size !== games.length ||
    games.some((g) => !voiceKeys.includes(g) && !touchKeys.includes(g))
  )
    return;
  for (const [keys, level, enabled] of [
    [voiceKeys, voiceLevel, mode !== "touch"],
    [touchKeys, touchLevel, mode !== "voice"],
  ]) {
    if (
      games.some((g) => keys.includes(g)) !== enabled ||
      (!catalog.noLevels &&
        (enabled ? ![1, 2, 3, 4, 5].includes(level) : level !== null))
    )
      return;
  }
  if (
    !Number.isInteger(retries) ||
    retries < 0 ||
    retries > 4 ||
    (channel === "whatsapp" && retries !== 0) ||
    (retries ? ![10, 15, 30].includes(delay) : delay !== 0)
  )
    return;
  if (b.whatsappVoiceCall !== undefined &&
      (b.whatsappVoiceCall !== true || channel !== "whatsapp" || mode === "touch")) return;
  const firstName = greetingName(b.firstName);
  const p = {
    ...(b.timeZone ? { timeZone: b.timeZone } : {}),
    ...(firstName ? { firstName } : {}),
    ...(b.whatsappVoiceCall ? { whatsappVoiceCall: true } : {}),
    language,
    channel,
    days,
    time,
    start,
    end,
    mode,
    games,
    voiceLevel,
    touchLevel,
    retries,
    delay,
  };
  if (next(p, now)) return p;
}
export const purpose = "vyva_b2c_brain_weekly_v1";
export const linkNeeded = (p) => p.channel === "whatsapp" || p.mode !== "voice";
export function claim(p, now, issue = linkNeeded) {
  const retry = p.attempt > 0;
  const due = next(p, now);
  const day = localDay(now, p.timeZone);
  const count = p.day === day ? p.count : 0;
  const token =
    !retry && issue(p)
      ? "bc0311ff22aa" + randomBytes(26).toString("hex")
      : null;
  const state = {
    ...p,
    due,
    attempt: 0,
    day,
    count: count + Number(p.channel === "phone"),
    call: randomUUID(),
    attempted: p.attempt,
    outcome: "claimed",
    conversation: null,
    ...(retry
      ? {}
      : {
          session: randomUUID(),
          ticket: token ? hash(token) : null,
          expires: now + 3600000,
          occurrence: p.due,
        }),
  };
  return { state, token };
}
export function outcome(p, event, route, agent, phone, now) {
  const d = event?.data,
    fail = event?.type === "call_initiation_failure",
    sip = d?.metadata?.body,
    call = d?.metadata?.phone_call;
  if (
    !agent ||
    p.outcome !== "dispatched" ||
    !p.conversation ||
    d?.agent_id !== agent ||
    p.conversation !== d.conversation_id
  )
    return;
  if (
    fail
      ? d.metadata?.type !== "sip" ||
        sip?.from_number !== "+" + route.digits ||
        sip?.to_number !== phone
      : event.type !== "post_call_transcription" ||
        call?.direction !== "outbound" ||
        call.agent_number !== "+" + route.digits ||
        call.external_number !== phone ||
        !["done", "failed"].includes(d.status) ||
        d.conversation_initiation_client_data?.dynamic_variables
          ?.appointment_id !== p.call
  )
    return;
  const reason = String(
    d.failure_reason ?? d.metadata?.termination_reason ?? "",
  ).toLowerCase();
  const missed = isMissed(reason);
  const due = now + p.delay * 60000;
  const retry =
    (fail || d.status === "failed") &&
    missed &&
    p.attempted < p.retries &&
    (!p.due || due < p.due) &&
    (!p.end || localDay(due, p.timeZone) <= p.end);
  return {
    ...p,
    outcome: fail ? "failed" : d.status,
    ...(retry ? { due, attempt: p.attempted + 1 } : {}),
  };
}
export function isMissed(reason) {
  return [
    "busy",
    "no-answer",
    "no_answer",
    "no answer",
    "user busy",
    "call not answered",
    "callee did not answer",
  ].includes(reason);
}

const copy = {
  fr: [
    "Brain Coach est programmé. Pour arrêter, envoyez STOP BRAIN.",
    "Demande Brain Coach annulée.",
    "Brain Coach arrêté.",
    "Ce créneau est passé. Choisissez un nouvel horaire.",
  ],
  en: [
    "Brain Coach scheduled. Send STOP BRAIN to stop.",
    "Brain Coach request cancelled.",
    "Brain Coach stopped.",
    "That time has passed. Choose a new schedule.",
  ],
  es: [
    "Brain Coach programado. Envía STOP BRAIN para detenerlo.",
    "Solicitud de Brain Coach cancelada.",
    "Brain Coach detenido.",
    "Ese horario ya pasó. Elige otro.",
  ],
  de: [
    "Brain Coach geplant. Zum Beenden STOP BRAIN senden.",
    "Brain Coach Anfrage storniert.",
    "Brain Coach beendet.",
    "Der Termin ist vorbei. Bitte neu planen.",
  ],
  pt: [
    "Brain Coach agendado. Envie STOP BRAIN para parar.",
    "Pedido de Brain Coach cancelado.",
    "Brain Coach parado.",
    "O horário já passou. Escolha outro.",
  ],
};

export function scheduleStore({
  purpose,
  label,
  prefix,
  copy,
  stopPattern,
  specificPattern,
  buildInvitation,
  nextOccurrence = next,
  activate = (db,phone,due,p) => activateTrial(db,phone,due,p.subscriber),
  protectExisting = (key,old,p) => process.env.B2C_PUBLIC_TRIAL === "true" &&
    (!p.subscriber || old.subscriber?.binding !== p.subscriber.binding),
  confirmation = (p) => copy[p.language][0],
  unavailable = (p) => trialUnavailable[p.language],
}) {
  function owner(key, phone) {
    const recipient = createHmac("sha256", key)
      .update(purpose + phone)
      .digest("hex");
    return {
      recipient,
      id: recipient
        .slice(0, 32)
        .replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, "$1-$2-$3-$4-$5"),
    };
  }
  function invitation(phone, p, nonce) {
    if (buildInvitation) return buildInvitation(phone, p, nonce);
    const body = inviteBody(phone, p, nonce);
    const [fields, ...buttons] = body.template.components;
    fields.parameters[0].text += " · " + label;
    fields.parameters[2].text += " (" + p.start + " – " + (p.end || "∞") + ")";
    for (const button of buttons)
      button.parameters[0].payload = button.parameters[0].payload.replace(
        "weekly:",
        prefix,
      );
    return body;
  }
  async function change(db, id, old, value) {
    const r = await db.query(
      "update communications_log set metadata=$4::jsonb where id=$1 and purpose=$2 and metadata=$3::jsonb returning id",
      [id, purpose, JSON.stringify(old), JSON.stringify(value)],
    );
    return r.rows.length === 1;
  }
  async function read(db, id) {
    return (
      await db.query(
        "select metadata from communications_log where id=$1 and purpose=$2",
        [id, purpose],
      )
    ).rows[0]?.metadata;
  }
  async function request(db, key, route, phone, p, send, now = Date.now()) {
    const { id, recipient } = owner(key, phone);
    const nonce = randomUUID(),
      pending = {
        nonce,
        created: now,
        expires: now + 86400000,
        sender: route.phoneId,
        sealed: protect(key, JSON.stringify(p)),
      };
    const r = await db.query(
      `insert into communications_log(id,channel,recipient,purpose,status,metadata)
 values($1,'whatsapp',$2,$3,'accepted',$4::jsonb) on conflict(id) do update
 set metadata=communications_log.metadata || excluded.metadata where communications_log.purpose=$3
 and coalesce((communications_log.metadata->>'requested')::bigint,0)<=$5 returning id`,
      [
        id,
        recipient,
        purpose,
        JSON.stringify({ pending, requested: now }),
        now - 60000,
      ],
    );
    if (!r.rows.length) return false;
    const parent = await send(invitation(phone, p, nonce));
    if (!parent?.startsWith("wamid.")) throw Error("Missing receipt");
    return (
      (
        await db.query(
          `update communications_log set metadata=jsonb_set(metadata,'{pending,parent}',to_jsonb($3::text))
 where id=$1 and purpose=$2 and metadata->'pending'->>'nonce'=$4 returning id`,
          [id, purpose, parent, nonce],
        )
      ).rows.length === 1
    );
  }
  async function receive(db, key, route, m, reply, now = Date.now()) {
    const stop = m.type === "text" && stopPattern.test(m.text.trim());
    const specific = stop && specificPattern.test(m.text);
    if (!stop && !m.payload?.startsWith(prefix)) return false;
    const { id } = owner(key, m.from),
      stamp = Date.parse(m.receivedAt);
    if (!Number.isFinite(stamp) || stamp > now + 60000)
      return !stop || specific;
    for (let i = 0; i < 5; i++) {
      const old = await read(db, id),
        v = old?.pending;
      if (stop) {
        if (!old || (!old.active && !v)) return specific;
        const active =
          old.active?.sender === route.phoneId &&
          stamp + 999 >= old.active.confirmed;
        const pending = v?.sender === route.phoneId && stamp + 999 >= v.created;
        if (!active && !pending) return specific;
        const result = {
          ...old,
          ...(active ? { active: null } : {}),
          ...(pending ? { pending: null } : {}),
        };
        if (!(await change(db, id, old, result))) continue;
        if (specific && active && now - stamp < 86400000)
          await reply(copy[old.active.language][2]);
        return specific;
      }
      if (
        !v ||
        v.sender !== route.phoneId ||
        !v.parent ||
        v.parent !== m.replyTo ||
        stamp + 999 < v.created ||
        now >= v.expires
      )
        return true;
      const { firstName, ...p } = JSON.parse(reveal(key, v.sealed));
      const button = invitation(m.from, p, v.nonce)
        .template.components.slice(1)
        .findIndex((b) => b.parameters[0].payload === m.payload);
      if (button < 0) return true;
      const due = nextOccurrence(p, now);
      const value = { ...old, pending: null };
      if (!button && due && old.active && !old.active.trial && protectExisting(key, old.active, p)) {
        if (!(await change(db, id, old, value))) continue;
        await reply(keepSchedule[p.language]);
        return true;
      }
      const trial = !button && due ? await activate(db,m.from,due,p,key) : {};
      if (!button && due && trial)
        value.active = {
          ...p, ...trial,
          ...(firstName ? { sealedFirstName: protect(key, firstName) } : {}),
          due,
          attempt: 0,
          confirmed: now,
          number: protect(key, m.from),
          sender: route.phoneId,
          line: route.line,
          day: old.active?.day ?? null,
          count: old.active?.count || 0,
        };
      if (!(await change(db, id, old, value))) continue;
      await reply(!trial ? unavailable(p) : !button && due
        ? confirmation(value.active) : copy[p.language][button ? 1 : 3]);
      return true;
    }
    throw Error("Concurrent schedule change");
  }

  return { owner, invitation, change, read, request, receive };
}
export const {
  owner,
  invitation,
  change,
  read,
  request,
  receive: receiveBrain,
} = scheduleStore({
  purpose,
  label: "Brain Coach",
  prefix: "brain:",
  copy,
  stopPattern:
    /^(stop|baja|arrêt|arreter|cancelar|annuler)( vyva| brain| brain coach)?[.!]?$/i,
  specificPattern: /brain/i,
});
