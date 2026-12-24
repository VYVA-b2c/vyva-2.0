import { randomUUID } from "node:crypto";
import { pool } from "../db.js";
import {
  marketSender,
  registeredSenders,
} from "../lib/brainCoachWhatsAppRoutes.js";
import {
  routeFor,
  hash,
  separateTrunk,
  agent as checkinAgent,
} from "../lib/privateAppointment.mjs";
import { healthInboundMessages } from "../lib/vyvaHealthInbound.js";
import { inviteName, readyInvite, reveal } from "../lib/publicCheckin.mjs";
import {
  scheduledContactOptedOut,
  liveScheduledRelayKey,
} from "./vyvaHealthScheduledLive.js";
import { getContactPolicyForDeployment } from "../lib/contactPolicyStore.js";
import { outboundDecision } from "../lib/outboundDecision.js";
import { graph } from "./privateAppointment.js";
import {
  generate,
  locales,
  voiceKeys,
  touchKeys,
} from "../lib/brainCoach/replenish.mjs";
import { spokenSession } from "../lib/brainCoach/spokenCalls.mjs";
import { redactPayload } from "../lib/brainCoach/publicPayload.js";
import {
  plan,
  owner,
  request,
  receiveBrain,
  purpose,
  read,
  change,
  next,
  claim,
  linkNeeded,
  outcome,
  isMissed,
} from "../lib/brainSchedule.mjs";

const env = process.env;
const key = () =>
  env.VERCEL_ENV === "production" &&
  /^[a-f0-9]{64}$/.test(env.B2C_CHECKIN_SCHEDULE_KEY || "")
    ? env.B2C_CHECKIN_SCHEDULE_KEY
    : null;
function context(country) {
  const sender = marketSender(country);
  if (!key() || !sender || !env[sender.tokenEnv] || !env[sender.appSecretEnv])
    return;
  const route = routeFor(
    country === "ES" ? "+34" : "+33",
    { ...env, PRIVATE_CHECKIN_MARKET: country },
    registeredSenders().filter((s) => s.id === sender.id),
  );
  if (route) return { route, key: key() };
}
const forPhone = (phone) => context(phone.startsWith("+34") ? "ES" : "FR");
// Scheduled calls may use a different agent from in-app voice sessions.
const brainAgent = () =>
  env.ELEVENLABS_BRAIN_SCHEDULE_AGENT_ID || env.ELEVENLABS_BRAIN_COACH_AGENT_ID;
const agent = brainAgent;
async function voice(path, body) {
  const r = await fetch("https://api.elevenlabs.io/v1/convai/" + path, {
    headers: {
      "xi-api-key": env.ELEVENLABS_API_KEY,
      "content-type": "application/json",
    },
    signal: AbortSignal.timeout(8000),
    redirect: "error",
    ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
  });
  if (!r.ok) throw Error("Voice unavailable");
  return r.json();
}
const template = "vyva_brain_coach_touch_v1";
const language = (l) => ({ en: "en_GB", pt: "pt_PT" })[l] || l;
const templates = async (c, name) =>
  (
    await graph(
      c,
      c.route.accountId +
        "/message_templates?fields=name,status,language,category,components&limit=100&name=" +
        name,
    )
  ).data || [];
async function eligible(c, phone, p, initial) {
  return canDeliver(c, phone, p, initial);
}
export async function canDeliver(c, phone, p, initial, wellness) {
  const agent = wellness?.agent ?? brainAgent;
  const relay = liveScheduledRelayKey();
  if (
    !relay ||
    !env.CRON_SECRET ||
    !["1", "true"].includes(env.META_VYVA_HEALTH_SEND_ENABLED) ||
    (await scheduledContactOptedOut(relay, phone))
  )
    return false;
  if (
    initial &&
    (await templates(c, inviteName)).filter((t) => readyInvite(t, p.language))
      .length !== 1
  )
    return false;
  if (wellness) {
    if (
      linkNeeded(p) &&
      !p.attempt &&
      (await templates(c, wellness.templateName(p))).filter((t) =>
        wellness.approved(t, p),
      ).length !== 1
    )
      return false;
  } else if (linkNeeded(p) && !p.attempt) {
    const list = await templates(c, template);
    if (
      list.filter(
        (t) =>
          t.name === template &&
          t.category === "UTILITY" &&
          t.status === "APPROVED" &&
          t.language === language(p.language) &&
          t.components?.some(
            (x) =>
              x.type === "BUTTONS" &&
              x.buttons?.length === 1 &&
              x.buttons[0].type === "URL" &&
              x.buttons[0].url ===
                "https://v2.vyva.life/brain-coach/scheduled#{{1}}",
          ),
      ).length !== 1
    )
      return false;
  }
  if (p.channel === "whatsapp" && (!wellness || p.mode === "touch"))
    return true;
  if (
    !env.ELEVENLABS_API_KEY ||
    !/^agent_[\w-]+$/.test(agent() || "") ||
    agent() === checkinAgent
  )
    return false;
  const policy = await getContactPolicyForDeployment(
    wellness ? "vyva_b2c_wellness" : "vyva_b2c_brain_coach",
  );
  const day = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Paris",
  }).format(Date.now());
  if (
    outboundDecision({
      policy: { ...policy, quietHoursStart: policy.quietHoursEnd },
      local_time: p.time,
      calls_today: day === p.day ? p.count : 0,
      purpose: wellness
        ? "wellness"
        : p.attempt
          ? "checkin_retry"
          : "brain_coach",
      requested_channel: "voice_outbound",
    }).decided_channel !== "voice_outbound"
  )
    return false;
  const trunk =
    c.route.country === "ES"
      ? env.PRIVATE_CHECKIN_TRUNK_HASH
      : env.BRAIN_COACH_FR_TRUNK_HASH;
  if (!separateTrunk(await voice("phone-numbers"), c, trunk)) return false;
  const info = await voice("agents/" + agent());
  return (
    info.agent_id === agent() &&
    (!wellness ||
      info.platform_settings?.overrides?.conversation_config_override?.agent
        ?.first_message === true) &&
    info.platform_settings?.overrides?.conversation_config_override?.agent
      ?.language === true &&
    (info.conversation_config?.agent?.language === p.language ||
      !!info.conversation_config?.language_presets?.[p.language])
  );
}
export { templates };
async function send(c, body) {
  const response = await graph(c, c.route.phoneId + "/messages", body);
  const id = response.messages?.[0]?.id;
  if (!id?.startsWith("wamid.")) throw Error("Missing receipt");
  return id;
}
export async function confirmBrain(req, res) {
  return confirmSchedule(req, res, plan, eligible, request);
}
export async function confirmSchedule(req, res, plan, eligible, request) {
  res.set("Cache-Control", "no-store");
  if (
    req.get("origin") !== "https://vyva-demo.mokadigital.chatgpt.site" ||
    !req.is("application/json")
  )
    return res.sendStatus(403);
  const p = plan(req.body);
  if (!p) return res.sendStatus(400);
  const phone = req.body.phone,
    c = forPhone(phone);
  try {
    if (!c || !(await eligible(c, phone, p, true))) return res.sendStatus(409);
    if (
      !(await request(pool, c.key, c.route, phone, p, (body) => send(c, body)))
    )
      return res.sendStatus(429);
    return res.status(202).json({ status: "pending" });
  } catch {
    return res.sendStatus(503);
  }
}
export async function inboundBrain(payload, secret, handled) {
  return inboundSchedule(payload, secret, handled, receiveBrain);
}
export async function inboundSchedule(payload, secret, handled, receiveBrain) {
  for (const country of ["ES", "FR"]) {
    const c = context(country);
    if (!c || env[c.route.appSecretEnv] !== secret) continue;
    for (const m of healthInboundMessages(
      payload,
      c.route.phoneId,
      c.route.accountId,
    )) {
      if (!m.from.startsWith(c.route.prefix)) continue;
      if (
        await receiveBrain(pool, c.key, c.route, m, (body) =>
          send(c, {
            messaging_product: "whatsapp",
            to: m.from.slice(1),
            type: "text",
            text: { body },
          }),
        )
      )
        handled.add(m.id);
    }
  }
}
async function modify(id, call, fn, metadataFor) {
  return updateCall(id, call, fn, { read, change, metadataFor });
}
export async function updateCall(id, call, fn, { read, change, metadataFor = (old, active) => ({ ...old, active }) }) {
  for (let i = 0; i < 4; i++) {
    const old = await read(pool, id);
    if (!old?.active || old.active.call !== call) return;
    const active = fn(old.active);
    if (!active || (await change(pool, id, old, metadataFor(old, active)))) return;
  }
  throw Error("Concurrent schedule update");
}
export async function finishBrain(event) {
  const d = event?.data;
  if (!key() || !agent() || agent() === checkinAgent || agent() !== d?.agent_id)
    return;
  const phone =
    d.metadata?.phone_call?.external_number ?? d.metadata?.body?.to_number;
  if (typeof phone !== "string") return;
  const c = forPhone(phone);
  if (!c) return;
  const { id } = owner(c.key, phone);
  const p = (await read(pool, id))?.active;
  if (p && p.line === c.route.line)
    await modify(id, p.call, (current) => {
      const result = outcome(current, event, c.route, agent(), phone, Date.now());
      const reason = String(d.failure_reason ?? d.metadata?.termination_reason ?? "").toLowerCase();
      // Nobody heard the exercises, so the next session may use them.
      return result && {
        ...result,
        unanswered: event.type === "call_initiation_failure" || (d.status === "failed" && isMissed(reason)),
      };
    }, (old, active) => ({
      ...old,
      active,
      // Rebooking replaces active, so discard missed picks in the same write.
      ...(active.unanswered && old.heard?.session === active.session
        ? { heard: { ...old.heard, picked: {} } }
        : {}),
    }));
}

async function deliver({ id, metadata: old }) {
  const p = old.active,
    now = Date.now(),
    phone = reveal(key(), p.number),
    c = forPhone(phone);
  if (
    !c ||
    owner(c.key, phone).id !== id ||
    p.sender !== c.route.phoneId ||
    p.line !== c.route.line
  )
    return;
  if (now - p.due >= 120000) {
    await change(pool, id, old, {
      ...old,
      active: { ...p, due: next(p, now), attempt: 0, outcome: "expired" },
    });
    return;
  }
  if (!(await eligible(c, phone, p, false)))
    throw Error("Delivery unavailable");
  if (Date.now() - p.due >= 120000) return;
  const { state, token } = claim(p, now);
  state.unanswered = false;
  const spoken = p.channel === "phone"
    ? spokenSession(p, state.session, old.heard, p.unanswered === true && old.heard?.session === p.session)
    : null;
  // Never repeat an exercise to fill a call. With nothing new and no touch
  // games, there is nothing to call about.
  const empty = spoken && !spoken.ready.length && p.mode === "voice";
  if (empty) state.outcome = "no_exercises";
  if (!(await change(pool, id, old, {
    ...old, ...(spoken ? { heard: spoken.heard } : {}), active: state,
  }))) return;
  if (spoken?.short.length)
    console.warn("brain_exercises_short", p.language, p.voiceLevel, spoken.short.join(","));
  if (spoken?.low.length)
    console.warn("brain_exercises_low", p.language, p.voiceLevel, spoken.low.join(","));
  if (empty) return;
  const current = async () =>
    Date.now() - p.due < 120000 &&
    (await read(pool, id))?.active?.call === state.call;
  if (token && (await current())) {
    const receipt = await send(c, {
      messaging_product: "whatsapp",
      to: phone.slice(1),
      type: "template",
      template: {
        name: template,
        language: { code: language(p.language) },
        components: [
          {
            type: "button",
            sub_type: "url",
            index: "0",
            parameters: [{ type: "text", text: token }],
          },
        ],
      },
    });
    await modify(id, state.call, (v) => ({
      ...v,
      message: hash(receipt),
      outcome: p.channel === "whatsapp" ? "sent" : "claimed",
    }));
  }
  if (p.channel !== "phone" || !(await current())) return;
  const result = await voice("sip-trunk/outbound-call", {
    agent_id: agent(),
    agent_phone_number_id: c.route.line,
    to_number: phone,
    async: true,
    conversation_initiation_client_data: {
      conversation_config_override: { agent: { language: p.language } },
      dynamic_variables: {
        appointment_id: state.call,
        preferred_language: p.language,
        session_id: state.session,
        session_mode: p.mode,
        voice_games:
          spoken.ready.join(",") || "none",
        touch_games:
          p.games.filter((g) => touchKeys.includes(g)).join(",") || "none",
        voice_exercises: spoken.exercises,
        voice_level: p.voiceLevel || 0,
        touch_level: p.touchLevel || 0,
        attempt: p.attempt + 1,
      },
    },
  });
  if (result.success !== true || !result.conversation_id)
    throw Error("Missing voice receipt");
  await modify(id, state.call, (v) => ({
    ...v,
    conversation: result.conversation_id,
    outcome: "dispatched",
  }));
}
export async function runBrain() {
  return runSchedule(purpose, deliver);
}
export async function runSchedule(purpose, deliver) {
  if (!key()) return;
  await pool.query(
    `update communications_log set metadata=metadata-'pending' where purpose=$1 and (metadata->'pending'->>'expires')::bigint<=$2`,
    [purpose, Date.now()],
  );
  await pool.query(
    `update communications_log set metadata=metadata-'active' where purpose=$1 and
  metadata->'active'->>'due' is null and (metadata->'active'->>'expires')::bigint<=$2`,
    [purpose, Date.now() - 86400000],
  );
  const { rows } = await pool.query(
    `select id,metadata from communications_log where purpose=$1 and
 (metadata->'active'->>'due')::bigint<=$2 order by (metadata->'active'->>'due')::bigint limit 100`,
    [purpose, Date.now()],
  );
  let errors = 0;
  await Promise.all(
    Array.from({ length: Math.min(5, rows.length) }, async () => {
      while (rows.length) {
        try {
          await deliver(rows.shift());
        } catch {
          errors++;
        }
      }
    }),
  );
  if (errors) throw Error("Schedule dispatch incomplete");
}

// Only return exercises, never a phone number, profile or schedule.
// Claim on a deliberate tap, not a WhatsApp link preview.
export async function playBrain(req, res) {
  res.set("Cache-Control", "private, no-store");
  const token = req.body?.ticket;
  if (
    !key() ||
    typeof token !== "string" ||
    !/^bc0311ff22aa[a-f0-9]{52}$/.test(token)
  )
    return res.sendStatus(400);
  try {
    const { rows } = await pool.query(
      `select id,metadata from communications_log where purpose=$1 and
   metadata->'active'->>'ticket'=$2 and (metadata->'active'->>'expires')::bigint>$3 limit 2`,
      [purpose, hash(token), Date.now()],
    );
    if (rows.length !== 1) return res.sendStatus(410);
    const { id, metadata: old } = rows[0],
      p = old.active;
    const locale = locales.find((l) => l.startsWith(p.language + "-"));
    const assets = (
      await pool.query(
        "select id,to_jsonb(a)->>'kind' as kind,labels,attributes,activity_key from public.bc_content_assets a where is_active and activity_key=any($1::text[]) order by id",
        [
          p.games.filter((k) =>
            ["face_name_match", "category_sort"].includes(k),
          ),
        ],
      )
    ).rows;
    const pools = Object.fromEntries(
      ["face_name_match", "category_sort"].map((k) => [
        k,
        assets.filter((a) => a.activity_key === k).map((a) => a.id),
      ]),
    );
    const steps = p.games
      .filter((k) => p.channel === "whatsapp" || touchKeys.includes(k))
      .map((k, i) => {
        const spoken = voiceKeys.includes(k),
          level = spoken ? p.voiceLevel : p.touchLevel;
        const item = generate(k, level, locale, p.session, pools);
        if (spoken) {
          const a = item.key;
          return {
            prompt: [
              item.prompt,
              ...(a.details || []).map((d) => d.question),
            ].join(" "),
            answer:
              a.primary ??
              a.number ??
              a.count ??
              a.sequence?.join(" ") ??
              a.details?.map((d) => d.question + " " + d.variants[0]).join(" "),
          };
        }
        const ids = item.payload.persona_ids || item.payload.card_ids || [];
        return {
          step_index: i,
          activity_key: k,
          area: "brain",
          level,
          params: {},
          completed: false,
          content: {
            id: randomUUID(),
            language: p.language,
            content_version: "bank19",
            payload: redactPayload(k, item.payload),
          },
          assets: assets.filter(
            (a) => a.activity_key === k && ids.includes(a.id),
          ),
        };
      });
    if (
      !steps.length ||
      Date.now() >= p.expires ||
      !(await change(pool, id, old, { ...old, active: { ...p, ticket: null } }))
    )
      return res.sendStatus(410);
    return res.json({ steps, language: p.language, session: p.session });
  } catch {
    return res.sendStatus(503);
  }
}

export { key, forPhone, voice, send };
