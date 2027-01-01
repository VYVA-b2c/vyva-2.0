import { randomBytes, randomUUID } from "node:crypto";
import {
  plan,
  claim,
  outcome,
  isMissed,
  scheduleStore,
  scheduledBrainFirstName,
} from "./brainSchedule.mjs";
import { hash } from "./privateAppointment.mjs";
export const wellnessAgent = "agent_8801mad47e4fed6sn8b1f57ekb76";
export const branch = "agtbrch_5201majgb0yjewqbep0s15he7v1z";
export const purpose = "vyva_b2c_wellness_weekly_v1";
export const store = scheduleStore({
  purpose,
  label: "Wellness",
  prefix: "wellness:",
  stopPattern:
    /^(stop|baja|arrêt|arreter|cancelar|annuler|parar|stopp|abbrechen)( vyva| wellness| bien[- ]être| bien[- ]etre| bienestar| bem[- ]estar| wohlbefinden| wohlfühlen)?[.!]?$/i,
  specificPattern: /wellness|bien|bem|wohl/i,
  copy: {
    en: [
      "Wellness scheduled. Send STOP WELLNESS to stop.",
      "Wellness request cancelled.",
      "Wellness stopped.",
      "Choose a new time.",
    ],
    fr: [
      "Bien-être programmé. Pour arrêter, envoyez STOP WELLNESS.",
      "Demande bien-être annulée.",
      "Séances bien-être arrêtées.",
      "Choisissez un nouvel horaire.",
    ],
    es: [
      "Bienestar programado. Envía STOP WELLNESS para parar.",
      "Solicitud de bienestar cancelada.",
      "Bienestar detenido.",
      "Elige otro horario.",
    ],
    de: [
      "Wellness geplant. Zum Beenden STOP WELLNESS senden.",
      "Wellness-Anfrage storniert.",
      "Wellness beendet.",
      "Bitte eine neue Uhrzeit wählen.",
    ],
    pt: [
      "Bem-estar agendado. Envie STOP WELLNESS para parar.",
      "Pedido de bem-estar cancelado.",
      "Bem-estar parado.",
      "Escolha outra hora.",
    ],
  },
});
// Planning estimates for the voice guide, not playback cutoffs or measured runtimes.
const voiceSeconds = {
  garden: 120,
  relax: 180,
  ground: 180,
  "seated-tai-chi": 240,
  "seated-yoga": 240,
  morning: 180,
  evening: 180,
};
const voiceKeys = Object.keys(voiceSeconds);
const standing =
  "tai-chi sit-to-stand heel-raises wall-push-ups side-steps".split(" ");
const touchKeys = [
  ...standing,
  ..."chair-yoga seated-strength calm-breathing shoulder-release ankle-mobility chest-opener hand-breathing".split(
    " ",
  ),
];
const convert = (obj, k) =>
  typeof k === "string" && Object.hasOwn(obj, k) ? obj[k] : undefined;
import { localDay } from "./scheduleZone.mjs";
export function wellnessPlan(b, now = Date.now()) {
  if (
    !b ||
    typeof b.jours !== "string" ||
    !/^[1-7]{1,7}$/.test(b.jours) ||
    b.voice_exercises !== undefined ||
    b.touch_exercises !== undefined
  )
    return;
  const mode = convert({ voix: "voice", ecran: "touch", duo: "dual" }, b.mode);
  const position = convert(
    { assis: "seated", appui: "supported_standing", mixte: "both" },
    b.position,
  );
  const pace = convert(
    { doux: "very_gentle", modere: "gentle", tonique: "dynamic" },
    b.rythme,
  );
  const channel = convert({ appel: "phone", whatsapp: "whatsapp" }, b.canal);
  // Older clients and existing bookings keep their explicit session budgets.
  const timed = b.duree !== undefined;
  if (
    !position ||
    !pace ||
    (timed &&
      (!["number", "string"].includes(typeof b.duree) ||
        !["5", "10", "15", "20", "30"].includes(String(b.duree))))
  )
    return;
  if (
    channel === "phone"
      ? !/^[1-5]$/.test(String(b.tentatives)) || Array.isArray(b.tentatives)
      : b.tentatives != null
  )
    return;
  const retries = channel === "phone" ? Number(b.tentatives) - 1 : 0;
  if ((!retries && b.delai != null) || Array.isArray(b.delai)) return;
  const p = plan(
    {
      phone: b.phone,
      consent: b.consent,
      language: b.language,
      days: Array.from(b.jours, Number),
      time: b.heure,
      timeZone: b.timeZone,
      start: b.debut,
      end: b.fin === "sans_fin" ? null : b.fin,
      channel,
      mode,
      games: b.jeux,
      firstName: typeof b.phone === "string" && b.phone.startsWith("+33") ? b.firstName : undefined,
      retries,
      delay: retries ? Number(b.delai) : 0,
    },
    now,
    { voiceKeys, touchKeys, noLevels: true },
  );
  if (
    !p ||
    typeof b.fin !== "string" ||
    (position === "seated" && p.games.some((id) => standing.includes(id)))
  )
    return;
  return { ...p, position, pace, ...(timed ? { minutes: Number(b.duree) } : {}) };
}
const openings = {
  en: "Hello, this is VYVA, your virtual companion, calling for your wellness session. Is this still a good moment?",
  fr: "Bonjour, c'est VYVA, votre compagne virtuelle, pour votre séance de bien-être. Est-ce toujours un bon moment ?",
  es: "Hola, soy VYVA, su compañera virtual, para su sesión de bienestar. ¿Sigue siendo un buen momento?",
  de: "Guten Tag, hier ist VYVA, Ihre virtuelle Begleiterin, zu Ihrer Wohlfühlstunde. Passt es Ihnen gerade noch?",
  pt: "Olá, é a VYVA, a sua companheira virtual, para a sua sessão de bem-estar. Continua a ser uma boa altura?",
};
const subset = (p, keys) => p.games.filter((id) => keys.includes(id));
const legacySeconds = (p) => p.minutes * (p.mode === "dual" ? 30 : 60);
export function callBody(p, route, phone) {
  const voice = subset(p, voiceKeys),
    touch = subset(p, touchKeys);
  const language = p.language;
  return {
    agent_id: wellnessAgent,
    agent_phone_number_id: route.line,
    to_number: phone,
    async: true,
    conversation_initiation_client_data: {
      branch_id: branch,
      conversation_config_override: {
        agent: { language, first_message: openings[language] },
      },
      dynamic_variables: {
        appointment_id: p.call,
        session_id: p.session,
        preferred_language: language,
        session_language: language,
        session_mode: p.mode,
        voice_exercises: voice.join(",") || "none",
        touch_exercises: touch.join(",") || "none",
        position: p.position,
        pace: p.pace,
        duration_seconds:
          p.mode === "touch"
            ? 60
            : p.minutes !== undefined
              ? legacySeconds(p)
              : voice.reduce((seconds, id) => seconds + voiceSeconds[id], 0),
        attempt: p.attempted + 1,
        player_connected: "no",
        visit_context: "No prior information.",
        activity: voice[0] || "none",
        inhale_seconds: 3,
        exhale_seconds: 4,
        check_in: "off",
      },
    },
  };
}
export const sessionData = (p) => ({
  exercises: subset(p, touchKeys),
  position: p.position,
  pace: p.pace,
  language: p.language,
  ...(p.minutes !== undefined ? { duration_seconds: legacySeconds(p) } : {}),
});
export const kind = (p) => (p.channel === "phone" ? "touch" : p.mode);
export const templateName = (p) => "vyva_wellness_" + kind(p) + "_v1";
export const locale = (l) => ({ en: "en_GB", pt: "pt_PT" })[l] || l;
const frenchSender = (route) => route?.country === "FR";
export function approved(t, p, route) {
  const buttons =
    t.components?.find((x) => x.type === "BUTTONS")?.buttons || [];
  const types = buttons.map((b) =>
    b.type === "URL" &&
    b.url === "https://v2.vyva.life/wellness/scheduled#{{1}}"
      ? "link"
      : b.type === "QUICK_REPLY"
        ? "call"
        : "invalid",
  );
  return (
    t.name === templateName(p) &&
    t.status === "APPROVED" &&
    t.category === "UTILITY" &&
    t.language === locale(p.language) &&
    (!frenchSender(route) ||
      t.components?.find((x) => x.type === "BODY")?.text?.match(/{{\w+}}/g)?.join(",") === "{{1}},{{2}}") &&
    types.join(",") ===
      { touch: "link", voice: "call", dual: "call,link" }[kind(p)]
  );
}
const notificationCopy = {
  en: ["Hello", "breathing", "relaxation", "gentle movement", "varied exercises"],
  fr: ["Bonjour", "respiration", "relaxation", "mouvements doux", "exercices variés"],
  es: ["Hola", "respiración", "relajación", "movimientos suaves", "ejercicios variados"],
  de: ["Hallo", "Atemübungen", "Entspannung", "sanfte Bewegung", "abwechslungsreiche Übungen"],
  pt: ["Olá", "respiração", "relaxamento", "movimentos suaves", "exercícios variados"],
};
const breathing = new Set(["garden", "calm-breathing", "hand-breathing"]);
const relaxation = new Set(["relax", "ground", "evening"]);

function notificationParameters(p, key) {
  const [greeting, ...categories] = notificationCopy[p.language];
  const name = scheduledBrainFirstName(p, key);
  const deliveryKind = kind(p);
  const games = deliveryKind === "dual" ? p.games :
    subset(p, deliveryKind === "touch" ? touchKeys : voiceKeys);
  const types = new Set(games.map((id) => breathing.has(id) ? 0 : relaxation.has(id) ? 1 : 2));
  const activityType = types.size === 1 ? categories[types.values().next().value] : categories[3];
  return [name ? greeting + " " + name + "." : greeting + ".", activityType]
    .map((text) => ({ type: "text", text }));
}
export function offer(p, phone, now, route, key) {
  const video = kind(p) !== "voice",
    callback = kind(p) !== "touch",
    components = [];
  if (frenchSender(route))
    components.push({ type: "body", parameters: notificationParameters(p, key) });
  const ticket = video ? "acad52" + randomBytes(29).toString("hex") : null;
  const tap = callback ? "wellness:call:" + randomUUID() : null;
  if (tap)
    components.push({
      type: "button",
      sub_type: "quick_reply",
      index: "0",
      parameters: [{ type: "payload", payload: tap }],
    });
  if (ticket)
    components.push({
      type: "button",
      sub_type: "url",
      index: callback ? "1" : "0",
      parameters: [{ type: "text", text: ticket }],
    });
  return {
    state: {
      ...p,
      ticket: ticket && hash(ticket),
      tap: tap && hash(tap),
      issued: now,
      expires: now + 3600000,
      message: null,
      linkPending: false,
    },
    body: {
      messaging_product: "whatsapp",
      to: phone.slice(1),
      type: "template",
      template: {
        name: templateName(p),
        language: { code: locale(p.language) },
        components,
      },
    },
  };
}
export function tapped(p, m, route, now) {
  const stamp = Date.parse(m.receivedAt);
  if (
    !p ||
    p.channel !== "whatsapp" ||
    p.sender !== route.phoneId ||
    p.line !== route.line ||
    !p.tap ||
    !p.message ||
    !m.replyTo ||
    hash(m.replyTo) !== p.message ||
    hash(m.payload) !== p.tap ||
    !Number.isFinite(stamp) ||
    stamp > now + 60000 ||
    stamp + 999 < p.issued ||
    now >= p.expires ||
    stamp >= p.expires
  )
    return;
  const day = localDay(now, p.timeZone);
  return {
    ...p,
    tap: null,
    day,
    count: (day === p.day ? p.count : 0) + 1,
    call: randomUUID(),
    attempted: 0,
    outcome: "claimed",
  };
}
export function start(p, now) {
  const { state } = claim(p, now, () => false);
  return {
    ...state,
    ticket: null,
    tap: null,
    message: null,
    linkPending: false,
    failure: null,
  };
}
export function finish(p, event, route, phone, now) {
  const d = event?.data,
    fail = event?.type === "call_initiation_failure";
  if (
    !p ||
    !d ||
    (!fail &&
      d.conversation_initiation_client_data?.dynamic_variables?.session_id !==
        p.session)
  )
    return;
  const result = outcome(p, event, route, wellnessAgent, phone, now);
  if (!result) return;
  const reason = String(
    d.failure_reason ?? d.metadata?.termination_reason ?? "",
  ).toLowerCase();
  const missed = (fail || d.status === "failed") && isMissed(reason);
  if (
    !fail &&
    missed &&
    (d.metadata?.call_duration_secs > 0 ||
      d.transcript?.some?.((t) => t.role === "user"))
  )
    return { ...p, outcome: "ended", linkPending: false };
  // Only explicit completion, never infer success from a disconnected conversation.
  const status = d.analysis?.data_collection_results?.wellness_outcome?.value;
  const complete =
    !fail &&
    d.status === "done" &&
    status === "completed" &&
    !/refus|cancel|safety|voicemail|declin|stop/.test(reason);
  if (
    !fail &&
    status &&
    status !== "completed" &&
    status !== "missed" &&
    status !== "unknown"
  )
    return { ...p, outcome: "ended", linkPending: false };
  const sip = d.metadata?.body;
  return {
    ...result,
    linkPending:
      p.channel === "phone" &&
      p.mode !== "voice" &&
      (complete || (missed && !result.attempt)),
    failure: fail
      ? {
          reason: /^[a-z _-]{1,60}$/.test(reason) ? reason : "other",
          sip: {
            type: d.metadata.type,
            code: String(sip.status_code ?? sip.sip_code ?? "")
              .replace(/[^0-9]/g, "")
              .slice(0, 3),
            callId: hash(String(sip.call_id ?? "")),
          },
          at: now,
        }
      : null,
  };
}
