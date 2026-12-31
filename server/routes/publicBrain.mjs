import { reportBinding, currentPermission, saveReport, touchState, finishTouch } from "../lib/brainCoach/scheduledReport.mjs";
import { noPerformance, reportFact, synthetic } from "../../shared/brain-reporting.mjs";
import { validName } from "../lib/medNotices.mjs";
import { trialBranch, trialVoice, reserve, settle } from "../lib/consumerTrial.mjs";
import { randomBytes, randomUUID } from "node:crypto";
import {
  whatsappVoice, whatsappTemplate, whatsappTemplateReady, whatsappVoiceButton,
  pinnedVoicePractice, publicVoicePractice, mediaConfig, supportsWhatsAppWorkflow,
  bookingMemorySubject, openWhatsAppMedia, verifyMediaEvent, voiceFeedback, voiceTicketPattern, callIdPattern,
} from "../lib/brainWhatsAppSchedule.mjs";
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
import { healthInboundMessages, healthDeliveryStatuses } from "../lib/vyvaHealthInbound.js";
import { localDay, bookingZone } from "../lib/scheduleZone.mjs";
import { inviteFor, readyInvite, reveal } from "../lib/publicCheckin.mjs";
import {
  scheduledContactOptedOut,
  liveScheduledRelayKey,
} from "./vyvaHealthScheduledLive.js";
import { getContactPolicyForDeployment } from "../lib/contactPolicyStore.js";
import { outboundDecision } from "../lib/outboundDecision.js";
import { graph } from "./privateAppointment.js";
import { locales, touchKeys } from "../lib/brainCoach/replenish.mjs";
import { spokenSession } from "../lib/brainCoach/spokenCalls.mjs";
import {
  assetActivities, reportRows, scheduledActivities, scheduledMark, scheduledPlayPurpose,
  scheduledPreview, scheduledReportPrefix, scheduledReportPurpose, scheduledReportToken, scheduledSteps,
} from "../lib/brainCoach/scheduledBrainPlay.mjs";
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
  scheduledBrainFirstName,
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
const scheduledGreetings = {
  en: ["Hello", "I'm your VYVA Brain Coach, an AI assistant. It's time for your scheduled session. Is now a good moment?"],
  es: ["Hola", "Soy su asistente de inteligencia artificial de VYVA Brain Coach. Es la hora de su sesión programada. ¿Es un buen momento?"],
  de: ["Hallo", "Ich bin Ihr KI-Assistent von VYVA Brain Coach. Es ist Zeit für Ihre geplante Sitzung. Passt es Ihnen gerade?"],
  fr: ["Bonjour", "Je suis votre assistant IA VYVA Brain Coach. C’est l’heure de votre séance. Est-ce un bon moment ?"],
  pt: ["Olá", "Sou o seu assistente de inteligência artificial da VYVA Brain Coach. Está na hora da sua sessão. É uma boa altura?"],
};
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
        "/message_templates?fields=id,name,status,language,category,components&limit=100&name=" +
        name,
    )
  ).data || [];
async function touchTemplateReady(c, p) {
  return (await templates(c, template)).filter((t) =>
    t.name === template && t.category === "UTILITY" && t.status === "APPROVED" &&
    t.language === language(p.language) && t.components?.some((x) =>
      x.type === "BUTTONS" && x.buttons?.length === 1 && x.buttons[0].type === "URL" &&
      x.buttons[0].url === "https://v2.vyva.life/brain-coach/scheduled#{{1}}"),
  ).length === 1;
}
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
    (await templates(c, inviteFor(p.timeZone))).filter((t) => readyInvite(t, p.language, p.timeZone, wellness ? undefined : c.route))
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
  } else if (whatsappVoice(p)) {
    if (!mediaConfig(env) || !env.ELEVENLABS_API_KEY ||
        !/^agent_[a-z0-9]+$/.test(agent() ?? "") || agent() === checkinAgent) return false;
    const [available, info, settings] = await Promise.all([
      templates(c, whatsappTemplate(p.mode, c.route.country)),
      voice("agents/" + agent()),
      graph(c, c.route.phoneId + "/settings"),
    ]);
    return whatsappTemplateReady(available, p.mode, c.route.country, language(p.language)) &&
      info.agent_id === agent() && supportsWhatsAppWorkflow(info) &&
      settings.calling?.status === "ENABLED" &&
      settings.calling?.call_icon_visibility === "DISABLE_ALL";
  } else if (linkNeeded(p) && !p.attempt && !(await touchTemplateReady(c, p))) return false;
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
  const day = localDay(Date.now(), p.timeZone);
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
    ((!wellness && !p.firstName && !p.sealedFirstName) ||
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
    (!res.locals?.accountBooking &&
      req.get("origin") !== "https://vyva-demo.mokadigital.chatgpt.site" &&
      !(req.path === "/api/public/med/confirm" && req.get("origin") === "https://start.vyva.life")) ||
    !req.is("application/json")
  )
    return res.sendStatus(403);
  const {trialOfferName,...body} = req.body ?? {};
  const p = plan(body);
  if (trialOfferName !== undefined) {
    if (!p || res.locals?.accountBooking || !validName(trialOfferName)) return res.sendStatus(400);
    p.trialOffers=true;
    p.firstName=trialOfferName;
  }
  if (!p) return res.sendStatus(400);
  delete p.subscriber;
  if (res.locals?.accountBooking?.subscriber) p.subscriber = res.locals.accountBooking.subscriber;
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
export async function inboundSchedule(payload, secret, handled, receiveBrain, receipt) {
  for (const country of ["ES", "FR"]) {
    const c = context(country);
    if (!c || env[c.route.appSecretEnv] !== secret) continue;
    if (receipt) {
      for (const event of healthDeliveryStatuses(payload,c.route.phoneId,c.route.accountId))
        await receipt(pool,c.route,event);
    }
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
    if (!old?.active || old.active.call !== call) return false;
    const active = fn(old.active);
    if (!active) return false;
    if (await change(pool, id, old, metadataFor(old, active))) return true;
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
  if (p?.trial && p.line === c.route.line && outcome(p,event,c.route,agent(),phone,Date.now()))
    await settle(pool,p,event.type === "call_initiation_failure" ? 0 : d.metadata?.call_duration_secs);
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
  const waVoice = whatsappVoice(p);
  const { state, token } = claim(p, now, waVoice ? (plan) => plan.mode === "dual" : linkNeeded);
  state.unanswered = false;
  const spoken = p.channel === "phone" || waVoice
    ? spokenSession(p, state.session, old.heard, p.unanswered === true && old.heard?.session === p.session,
        waVoice ? 50 : undefined)
    : null;
  const empty = spoken && !spoken.ready.length && p.mode === "voice";
  if (empty) state.outcome = "no_exercises";
  const voiceTicket = waVoice && spoken.ready.length ? "bc2_" + randomBytes(32).toString("hex") : null;
  if (waVoice && token && !voiceTicket && !(await touchTemplateReady(c, p)))
    throw Error("Delivery unavailable");
  if (voiceTicket) {
    state.whatsAppVoice = { ticket: hash(voiceTicket), status: "sending",
      practice: pinnedVoicePractice(p, spoken.items), heard: spoken.heard };
  } else if (waVoice) {
    delete state.whatsAppVoice;
  }
  if (!(await change(pool, id, old, {
    ...old, ...(spoken && !waVoice ? { heard: spoken.heard } : {}), active: state,
  }))) return;
  if (spoken?.short.length)
    console.warn("brain_exercises_short", p.language, p.voiceLevel, spoken.short.join(","));
  if (spoken?.low.length)
    console.warn("brain_exercises_low", p.language, p.voiceLevel, spoken.low.join(","));
  if (empty) return;
  const current = async () =>
    Date.now() - p.due < 120000 &&
    (await read(pool, id))?.active?.call === state.call;
  if ((token || voiceTicket) && (await current()) &&
      await reserve(pool,state,phone,"brain:"+state.call)) {
    const receipt = await send(c, {
      messaging_product: "whatsapp",
      to: phone.slice(1),
      type: "template",
      template: {
        name: voiceTicket ? whatsappTemplate(p.mode, c.route.country) : template,
        language: { code: language(p.language) },
        components: [
          ...(token ? [{ type: "button", sub_type: "url", index: "0",
            parameters: [{ type: "text", text: token }] }] : []),
          ...(voiceTicket ? [whatsappVoiceButton(voiceTicket, p.mode)] : []),
        ],
      },
    });
    await modify(id, state.call, (v) => ({
      ...v,
      message: hash(receipt),
      outcome: p.channel === "whatsapp" ? "sent" : "claimed",
      ...(voiceTicket ? { whatsAppVoice: { ...v.whatsAppVoice, status: "invited" } } : {}),
    }));
  }
  if (p.channel !== "phone" || !(await current())) return;
  const firstName = scheduledBrainFirstName(p, c.key);
  const [hello, introduction] = scheduledGreetings[p.language];
  const body = {
    agent_id: agent(),
    agent_phone_number_id: c.route.line,
    to_number: phone,
    async: true,
    conversation_initiation_client_data: {
      conversation_config_override: { agent: {
        language: p.language,
        ...(firstName ? { first_message: `${hello} ${firstName}. ${introduction}` } : {}),
      } },
      dynamic_variables: {
        first_name: firstName,
        appointment_id: state.call,
        preferred_language: p.language,
        session_id: state.session,
        // The shared agent falls back to B2B client tools if this string is absent.
        scheduled_whatsapp: "false",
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
  };
  if (!await trialVoice(pool,state,phone,state.call,body.agent_id,undefined,body.conversation_initiation_client_data) ||
      (state.trial && !await current())) return;
  const result = await voice("sip-trunk/outbound-call", body);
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

// Called only after Meta webhook and sender validation.
export async function connectBrainWhatsApp(call, sender) {
  const match = voiceTicketPattern.test(call.cta_payload ?? "");
  if (!match) return false;
  const phone = "+" + call.from.replace(/^\+/, "");
  const c = forPhone(phone);
  const config = mediaConfig(env);
  if (!config || !liveScheduledRelayKey() || !c ||
      sender.phoneId !== c.route.phoneId || sender.accountId !== c.route.accountId ||
      !callIdPattern.test(call.id)) return true;
  const id = owner(c.key, phone).id;
  const old = await read(pool, id);
  const p = old?.active;
  const occurrence = hash(call.cta_payload);
  if (!p || !whatsappVoice(p) || p.sender !== sender.phoneId ||
      p.whatsAppVoice?.ticket !== occurrence || p.whatsAppVoice.status !== "invited" ||
      p.expires <= Date.now() || reveal(c.key, p.number) !== phone ||
      await scheduledContactOptedOut(liveScheduledRelayKey(), phone)) return true;
  // A legacy booking can omit the zone. Reject a corrupt stored value before any voice request.
  const voiceScheduleZone = bookingZone(p);
  if (!voiceScheduleZone) return true;
  const voiceCall = { ...p.whatsAppVoice, status: "connecting", callId: call.id };
  if (!(await change(pool, id, old, { ...old, active: { ...p, whatsAppVoice: voiceCall } }))) return true;
  const act = (action, answer) => graph(c, c.route.phoneId + "/calls", {
    messaging_product: "whatsapp", call_id: call.id, action,
    ...(answer ? { session: { sdp_type: "answer", sdp: answer } } : {}),
  }).then((result) => {
    if (result.success !== true) throw Error("WhatsApp voice action failed");
  });
  const current = async () => {
    const active = (await read(pool, id))?.active;
    return active?.call === p.call && active.whatsAppVoice?.callId === call.id &&
      ["connecting", "connected"].includes(active.whatsAppVoice.status);
  };
  try {
    const agentId = agent();
    if (!/^agent_[a-z0-9]+$/.test(agentId ?? "") || agentId === checkinAgent) throw Error("Missing scheduled agent");
    const trialId = trialBranch(p,agentId);
    const info = await voice("agents/" + agentId + (trialId ? "?branch_id=" + trialId : ""));
    if (trialId && !info.version_id) throw Error("Missing trial version");
    if (info.agent_id !== agentId || !supportsWhatsAppWorkflow(info)) throw Error("WhatsApp agent workflow unavailable");
    if (!await trialVoice(pool,p,phone,p.call,agentId,info)) throw Error("Call unavailable");
    const versionId = info.version_id;
    const query = new URLSearchParams({ agent_id: agentId, version_id: versionId });
    const { signed_url: signedUrl } = await voice("conversation/get-signed-url?" + query);
    if (!(await current())) throw Error("Booking cancelled");
    const reply = await openWhatsAppMedia(config, {
      offer: call.session.sdp, occurrence, b2cSessionMode: p.mode,
      voiceScheduleZone,
      ...bookingMemorySubject(env, owner(c.key, phone).recipient, p.confirmed),
      greetingName: scheduledBrainFirstName(p, c.key),
      practice: publicVoicePractice(voiceCall.practice),
      voiceProvider: { name: "elevenlabs", agentId, versionId, signedUrl },
    });
    const connected = await modify(id, p.call, (active) => {
      if (active.whatsAppVoice?.callId !== call.id || active.whatsAppVoice.status !== "connecting") return;
      return { ...active, whatsAppVoice: { ...active.whatsAppVoice, status: "connected", sessionId: reply.sessionId } };
    });
    if (!connected || !(await current())) throw Error("Booking cancelled");
    await act("pre_accept", reply.answer);
    if (!(await current())) throw Error("Booking cancelled");
    await act("accept", reply.answer);
    if (voiceCall.heard) await modify(id, p.call, (active) =>
      active.whatsAppVoice?.callId === call.id ? active : undefined,
    (record, active) => ({ ...record, active, heard: voiceCall.heard }));
  } catch {
    await act("terminate").catch(() => undefined);
    await modify(id, p.call, (active) => ({ ...active, whatsAppVoice: {
      ...active.whatsAppVoice, status: "failed", practice: null,
    } }));
  }
  return true;
}

async function whatsAppOccurrence(data) {
  const { rows } = await pool.query(
    `select id,metadata from communications_log where purpose=$1 and
      metadata->'active'->'whatsAppVoice'->>'ticket'=$2 and
      metadata->'active'->'whatsAppVoice'->>'sessionId'=$3 limit 2`,
    [purpose, data.occurrence, data.sessionId],
  );
  return rows.length === 1 ? rows[0] : undefined;
}

export async function brainWhatsAppFeedback(req, res) {
  res.set("Cache-Control", "no-store");
  const config = mediaConfig(env);
  const data = key() && verifyMediaEvent(config?.key, "feedback", req.body, req.get("x-vyva-feedback"));
  if (!data) return res.sendStatus(401);
  try {
    const record = await whatsAppOccurrence(data);
    const active = record?.metadata.active;
    if (active?.whatsAppVoice.status !== "connected") return res.sendStatus(410);
    const phone = reveal(key(), active.number);
    const relayKey = liveScheduledRelayKey();
    if (!relayKey) return res.sendStatus(410);
    const [optedOut, feedback] = await Promise.all([
      scheduledContactOptedOut(relayKey, phone),
      voiceFeedback(active.whatsAppVoice.practice, data, async (number, answer, lang) =>
        (await pool.query("select bc_editorial.score_numeric_match_key($1::jsonb,$2,$3) as score",
          [JSON.stringify({number}), locales.find((l) => l.startsWith(lang + "-")), answer])).rows[0]?.score),
    ]);
    if (optedOut) return res.sendStatus(410);
    return res.json(feedback);
  } catch { return res.sendStatus(503); }
}

const dualVoiceReportPurpose = "vyva_demo_brain_dual_voice_v1";

export function dualVoiceRows(practice, scores) {
  if (!practice || !Array.isArray(scores) || scores.length > practice.items.length) return [];
  const items = new Map(practice.items.map(item => [item.id, item]));
  const totals = new Map();
  for (const score of scores) {
    const item = items.get(score?.id);
    if (!item || noPerformance(item.activity) || item.key?.participation || !Number.isInteger(score.correct) ||
        !Number.isInteger(score.possible) || score.correct < 0 || score.correct > score.possible ||
        score.possible < 1 || score.possible > Math.max(1, item.questions.length)) return [];
    items.delete(score.id);
    const row = totals.get(item.activity) ?? { activity: item.activity, level: practice.difficulty, correct: 0, possible: 0 };
    row.correct += score.correct;
    row.possible += score.possible;
    totals.set(item.activity, row);
  }
  return [...totals.values()];
}

export async function brainWhatsAppResults(req, res) {
  res.set("Cache-Control", "no-store");
  const config = mediaConfig(env);
  const data = key() && verifyMediaEvent(config?.key, "result", req.body, req.get("x-vyva-result"));
  if (!data) return res.sendStatus(401);
  try {
    const record = await whatsAppOccurrence(data);
    if (!record) return res.sendStatus(204);
    const { id, metadata } = record;
    const p = metadata.active;
    const call = p.whatsAppVoice;
    if (call.status !== "connected") return res.sendStatus(204);
    const c = forPhone(reveal(key(), p.number));
    if (!c || p.sender !== c.route.phoneId) return res.sendStatus(503);
    const result = await graph(c, c.route.phoneId + "/calls", {
      messaging_product: "whatsapp", call_id: call.callId, action: "terminate",
    }).catch(() => undefined);
    // Meta can report the call already closed after the caller hung up.
    if (!result?.success && data.metrics?.technicalStop !== true) return res.sendStatus(503);
    if (p.mode === "dual" && typeof p.session === "string" && !synthetic(p)) {
      const rows = dualVoiceRows(call.practice, data.voiceScores);
      await pool.query(
        "insert into communications_log(id,channel,recipient,purpose,status,metadata) values ($1,'web',$2,$3,'accepted',$4::jsonb) on conflict(id) do nothing",
        [p.session, id, dualVoiceReportPurpose, JSON.stringify({ rows, expires: Date.now() + 30 * 86400000 })],
      );
      if (rows.length) {
        try {
          await sendPlayReport({...scheduledPreview(p, scheduledActivities(p)), ...reportBinding({...p, scheduleId:id}),
            mode:"dual", marks:[], expires:p.expires, voiceCount:rows.length});
        } catch { console.warn("brain_dual_report_failed"); }
      }
    }
    await modify(id, p.call, (active) => {
      if (active.whatsAppVoice.sessionId !== data.sessionId || active.whatsAppVoice.status !== "connected") return active;
      return { ...active, whatsAppVoice: { ...active.whatsAppVoice, status: "finished", practice: null } };
    });
    return res.sendStatus(204);
  } catch { return res.sendStatus(503); }
}

const ticketPattern = /^bc0311ff22aa[a-f0-9]{52}$/;
const playTokenPattern = /^[a-f0-9]{64}$/;
const reportTemplate = "vyva_brain_coach_progress_v2";
const reportButton = "https://console.vyva.life/member/brain-coach/report#{{1}}";

function privateResponse(res) {
  res.set("Cache-Control", "private, no-store");
  res.set("Referrer-Policy", "no-referrer");
}

async function findTicket(ticket) {
  if (!key() || typeof ticket !== "string" || !ticketPattern.test(ticket)) return;
  const { rows } = await pool.query(
    `select id,metadata from communications_log where purpose=$1 and
      metadata->'active'->>'ticket'=$2 and (metadata->'active'->>'expires')::bigint>$3 limit 2`,
    [purpose, hash(ticket), Date.now()],
  );
  return rows.length === 1 ? rows[0] : undefined;
}

export async function previewBrain(req, res) {
  privateResponse(res);
  try {
    const row = await findTicket(req.body?.ticket);
    if (!row) return res.sendStatus(410);
    const plan = row.metadata.active;
    const activities = scheduledActivities(plan);
    if (!activities.length) return res.sendStatus(410);
    return res.json(scheduledPreview(plan, activities));
  } catch {
    return res.sendStatus(503);
  }
}

// Claim the ticket and create the play record in the same statement.
export async function playBrain(req, res) {
  privateResponse(res);
  try {
    const row = await findTicket(req.body?.ticket);
    if (!row) return res.sendStatus(410);
    const { id, metadata: old } = row, plan = old.active;
    const activities = scheduledActivities(plan);
    if (!activities.length) return res.sendStatus(410);
    const assets = (await pool.query(
      "select id,to_jsonb(a)->>'kind' as kind,labels,attributes,activity_key from public.bc_content_assets a where is_active and activity_key=any($1::text[]) order by id",
      [activities.map(({ activity }) => activity).filter(activity => assetActivities.includes(activity))],
    )).rows;
    const access = randomBytes(32).toString("hex");
    const play = { ...scheduledPreview(plan, activities), assets, session: plan.session, mode: plan.mode,
      scheduleId: id, confirmed: plan.confirmed, sender: plan.sender,
      expires: Date.now() + 2 * 3600000, marks: [] };
    const steps = scheduledSteps(play);
    const claimed = await pool.query(
      `with claimed as (
        update communications_log set metadata=jsonb_set(metadata,'{active,ticket}','null'::jsonb,false)
          where id=$1 and purpose=$2 and metadata->'active'->>'ticket'=$4
          and (metadata #- '{active,whatsAppVoice}')=($3::jsonb #- '{active,whatsAppVoice}')
          and (metadata->'active'->>'expires')::bigint>$5 returning id
      )
      insert into communications_log (channel,recipient,purpose,status,metadata)
        select 'web',$6,$7,'accepted',$8::jsonb from claimed returning id`,
      [id, purpose, JSON.stringify(old), hash(req.body.ticket),
        Date.now(), hash(access), scheduledPlayPurpose, JSON.stringify(play)],
    );
    if (claimed.rows.length !== 1) return res.sendStatus(410);
    return res.json({ steps, language: play.language, session: play.session, playToken: access });
  } catch {
    return res.sendStatus(503);
  }
}

function reportDestination(schedule, play) {
  const active = schedule?.active;
  if (!currentPermission(active, play)) return;
  const phone = reveal(key(), active.number);
  if (!phone) return;
  const c = forPhone(phone);
  if (c?.route.phoneId === play.sender && owner(c.key, phone).id === play.scheduleId) return { c, phone, active };
}

async function sendPlayReport(play) {
  const binding = reportBinding(play);
  if (!binding || synthetic(play)) return;
  const rows = reportRows(play.marks).filter(row =>
    reportFact({...row, mode:"touch", status:"scored"})?.kind === "scored");
  if (play.mode === "dual" && !play.voiceCount &&
      await finishTouch(pool, scheduledReportPurpose, binding, rows)) return;
  const relay = liveScheduledRelayKey();
  if ((!rows.length && !play.voiceCount) || !relay || !["1", "true"].includes(env.META_VYVA_HEALTH_SEND_ENABLED)) return;
  const destination = reportDestination(await read(pool, play.scheduleId), play);
  if (!destination) return;
  const { c, phone } = destination;
  if (await scheduledContactOptedOut(relay, phone)) return;
  const list = await templates(c, reportTemplate);
  if (list.filter(item => item.name === reportTemplate && item.status === "APPROVED" &&
    item.category === "UTILITY" && item.language === language(play.language) &&
    item.components?.some(component => component.type === "BUTTONS" &&
      component.buttons?.length === 1 && component.buttons[0].type === "URL" &&
      component.buttons[0].url === reportButton)).length !== 1) {
    console.warn("brain_scheduled_report_template_unavailable", play.language, c.route.country);
    return;
  }

  const token = scheduledReportPrefix + randomBytes(26).toString("hex");
  const metadata = {language:play.language, date:play.date, rows, binding,
    touchStatus:rows.length ? "scored" : "pending", touchUntil:play.expires + 2 * 3600000,
    ...(play.mode === "dual" ? {dual:{session:play.session,scheduleId:play.scheduleId}} : {}),
    expires:Date.now() + 30 * 86400000};
  // Recheck after the provider preflight so an intervening STOP blocks delivery.
  if (!reportDestination(await read(pool, play.scheduleId), play) || await scheduledContactOptedOut(relay, phone)) return;
  if (!await saveReport(pool, scheduledReportPurpose, hash(token), metadata)) return;
  if (!await reserve(pool,destination.active,phone,"report:"+token)) return;
  await send(c, {
    messaging_product: "whatsapp", to: phone.slice(1), type: "template",
    template: {
      name: reportTemplate, language: { code: language(play.language) },
      components: [
        { type: "body", parameters: [{ type: "text", text: String(rows.length || play.voiceCount) }] },
        { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: token }] },
      ],
    },
  });
}

export async function recordBrainStep(req, res) {
  privateResponse(res);
  const body = req.body;
  if (!body || typeof body.playToken !== "string" || !playTokenPattern.test(body.playToken) ||
    !Number.isSafeInteger(body.index) || body.index < 0 || typeof body.skipped !== "boolean" ||
    Object.keys(body).some(field => !["playToken", "index", "skipped", "raw"].includes(field)))
    return res.sendStatus(400);
  if (!key()) return res.sendStatus(410);
  try {
    for (let attempt = 0; attempt < 4; attempt++) {
      const { rows } = await pool.query(
        `select id,metadata from communications_log where purpose=$1 and recipient=$2
         and (metadata->>'expires')::bigint>$3 limit 2`,
        [scheduledPlayPurpose, hash(body.playToken), Date.now()],
      );
      if (rows.length !== 1) return res.sendStatus(410);
      const { id, metadata: play } = rows[0];
      if (body.index < play.marks.length) return res.json({ marks: play.marks });
      const step = play.activities[body.index];
      if (!step || body.index !== play.marks.length) return res.sendStatus(409);
      const mark = scheduledMark(play, step, body);
      if (!mark) return res.sendStatus(422);
      const updated = { ...play, marks: [...play.marks, mark] };
      const saved = await pool.query(
        `update communications_log set metadata=$4::jsonb where id=$1 and purpose=$2 and metadata=$3::jsonb
           and (metadata->>'expires')::bigint>$5 returning id`,
        [id, scheduledPlayPurpose, JSON.stringify(play), JSON.stringify(updated), Date.now()],
      );
      if (!saved.rows.length) continue;
      // Only the request that commits the final mark may send, even after a lost response.
      if (updated.marks.length === play.activities.length) {
        try { await sendPlayReport(updated); }
        catch { console.warn("brain_scheduled_report_failed"); }
      }
      return res.json({ marks: updated.marks });
    }
  } catch {
    return res.sendStatus(503);
  }
  return res.sendStatus(503);
}

export async function readBrainReport(req, res) {
  privateResponse(res);
  const token = req.body?.token;
  if (!key() || typeof token !== "string" || !scheduledReportToken.test(token)) return res.sendStatus(404);
  try {
    const { rows } = await pool.query(
      `select metadata from communications_log where purpose=$1 and recipient=$2
       and (metadata->>'expires')::bigint>$3 limit 2`,
      [scheduledReportPurpose, hash(token), Date.now()],
    );
    if (rows.length !== 1) return res.sendStatus(404);
    const metadata = rows[0].metadata;
    const { language, date, rows: marks, dual, binding } = metadata;
    // Unbound legacy links cannot prove continuing permission.
    if (!reportBinding(binding) || synthetic(metadata) ||
        (dual && (dual.session !== binding.session || dual.scheduleId !== binding.scheduleId))) return res.sendStatus(404);
    const relay = liveScheduledRelayKey();
    const destination = reportDestination(await read(pool, binding.scheduleId), binding);
    if (!relay || !destination || await scheduledContactOptedOut(relay, destination.phone)) return res.sendStatus(404);
    let voice;
    if (dual) {
      const { rows: saved } = await pool.query(
        "select metadata->'rows' as rows from communications_log where id=$1 and recipient=$2 and purpose=$3 and (metadata->>'expires')::bigint>$4",
        [dual.session, dual.scheduleId, dualVoiceReportPurpose, Date.now()],
      );
      voice = saved.length === 1
        ? { status: saved[0].rows.length ? "scored" : "unscored", rows: saved[0].rows }
        : { status: "pending", rows: [] };
    }
    if (marks.some(row => reportFact({...row, mode:"touch", status:"scored"})?.kind !== "scored")) return res.sendStatus(404);
    if (voice?.rows.some(row => reportFact({...row, mode:"voice", status:"scored"})?.kind !== "scored"))
      return res.sendStatus(404);
    if (voice) voice.rows = voice.rows.map(({activity,level,correct,possible}) => ({activity,level,correct,possible}));
    return res.json({ language, date, ...(voice ? { voice, touchStatus:touchState(metadata) } : {}), rows: marks.map(({ activity, level, correct, possible }) =>
      ({ activity, level, correct, possible })) });
  } catch {
    return res.sendStatus(503);
  }
}
export { key, forPhone, voice, send };
