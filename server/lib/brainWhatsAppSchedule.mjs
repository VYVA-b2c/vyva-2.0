import { createHmac, timingSafeEqual } from "node:crypto";
import { hash } from "./privateAppointment.mjs";
import { digits, locales } from "./brainCoach/replenish.mjs";

export const whatsappVoice = (plan) =>
  plan.channel === "whatsapp" && plan.whatsappVoiceCall === true && ["voice", "dual"].includes(plan.mode);
export const digestPattern = /^[a-f0-9]{64}$/;
export const voiceTicketPattern = /^bc2_[a-f0-9]{64}$/;
export const callIdPattern = /^wacid\.[\w+=/-]{1,250}$/;
export const sessionIdPattern = /^[a-f0-9-]{36}$/;
const mac = (key, value) => createHmac("sha256", key).update(value).digest("hex");

export function whatsappTemplate(mode, country) {
  const version = mode === "dual" && country === "FR" ? "v2" : "v1";
  return `vyva_b2c_brain_coach_${mode}_${version}`;
}

export function whatsappTemplateReady(list, mode, country, language) {
  const matches = list.filter((t) => t.name === whatsappTemplate(mode, country) &&
    t.language === language && t.category === "UTILITY" && t.status === "APPROVED");
  const buttons = matches[0]?.components?.find((x) => x.type === "BUTTONS")?.buttons;
  if (matches.length !== 1 || !Array.isArray(buttons)) return false;
  if (mode === "voice") return buttons.length === 1 && buttons[0].type === "VOICE_CALL";
  return mode === "dual" && buttons.length === 2 && buttons[0].type === "URL" &&
    buttons[0].url === "https://v2.vyva.life/brain-coach/scheduled#{{1}}" &&
    buttons[1].type === "VOICE_CALL";
}

export function whatsappVoiceButton(ticket, mode) {
  return { type: "button", sub_type: "voice_call", index: mode === "dual" ? "1" : "0",
    parameters: [{ type: "ttl_minutes", ttl_minutes: 60 }, { type: "payload", payload: ticket }] };
}

export function pinnedVoicePractice(plan, selected) {
  const items = selected.map((item) => ({ ...item, questions: item.key.details?.map((q) => q.question) ?? [] }));
  return { language: plan.language, difficulty: plan.voiceLevel, items };
}

export function publicVoicePractice({ language, difficulty, items }) {
  return { language, difficulty, items: items.map(({ id, activity, prompt, questions }) =>
    ({ id, activity, prompt, questions, options: [] })) };
}

const words = (value) => String(value).normalize("NFKC").toLowerCase()
  .trim().replace(/[.,!?;:]+$/u, "").replace(/\s+/gu, " ");
const digitWord = (token) => token.normalize("NFD").replace(/\p{M}/gu, "");
const spokenDigitValues = new Map(locales.map((locale, index) => [locale.slice(0, 2),
  new Map(digits[index].map((word, value) => [digitWord(word), String(value)])),
]));
const leadingArticle = {
  en: /^(?:a|an|the) /u,
  es: /^(?:el|la|los|las|un|una|unos|unas) /u,
  de: /^(?:der|die|das|den|dem|des|ein|eine|einen|einem|einer|eines) /u,
  fr: /^(?:(?:le|la|les|un|une|des) |l['’])/u,
  pt: /^(?:o|a|os|as|um|uma|uns|umas) /u,
};

// Match a complete affirmative reply, never a keyword inside a longer claim.
const recallFrames = {
  en: /^(?:it was|it is|the answer is) /u,
  es: /^(?:era|fue|la respuesta es) /u,
  fr: /^(?:c['’]était|c['’]est|la réponse est) /u,
  de: /^(?:es war|das war|die antwort ist) /u,
  pt: /^(?:era|foi|a resposta é) /u,
};

export async function voiceFeedback(practice, { itemId, questionIndex, answer, grounded }, numericScore) {
  const item = practice.items.find(({ id }) => id === itemId);
  if (!item || !Number.isSafeInteger(questionIndex) || questionIndex < 0 ||
      questionIndex >= Math.max(1, item.questions.length) || typeof answer !== "string" ||
      !answer.trim() || answer.length > 80) return { feedback: "unclear" };
  const key = item.key;
  if (key.participation) return { feedback: "participation" };
  const candidate = words(answer);
  if (!candidate) return { feedback: "unclear" };
  if (key.sequence) {
    const digitValues = spokenDigitValues.get(practice.language);
    const seq = candidate.split(/[\s,.-]+/u)
      .map((token) => key.spoken_tokens?.[token] ?? digitValues?.get(digitWord(token)) ?? token).join("");
    if (!/^\d+$/.test(seq)) return { feedback: "unclear" };
    return seq === key.sequence.join("") ? { feedback: "correct" }
      : { feedback: "incorrect", reviewAnswer: key.sequence.join(" ") };
  }
  const number = key.number ?? key.count;
  if (number !== undefined) {
    const score = await numericScore(number, answer, practice.language);
    return score === 1 ? { feedback: "correct" } : score === 0
      ? { feedback: "incorrect", reviewAnswer: String(number) } : { feedback: "unclear" };
  }
  const variants = (key.details?.[questionIndex]?.variants ?? key.accept ?? []).map(words);
  const article = leadingArticle[practice.language];
  if (variants.includes(candidate) || (article && variants.includes(candidate.replace(article, ""))))
    return { feedback: "correct" };
  const stripArticle = (value) => article ? value.replace(article, "") : value;
  const frame = item.activity === "immediate_story_recall" ? recallFrames[practice.language] : undefined;
  const bare = stripArticle(frame ? candidate.replace(frame, "") : candidate);
  if (variants.includes(bare)) return { feedback: "correct" };
  // A complete, verified answer is scored against the accepted answers.
  if (grounded === true && variants.length && /\p{L}/u.test(bare)) {
    const tokens = value => value.match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
    const reply = tokens(bare);
    const matches = variants.some(variant => {
      const expected = tokens(stripArticle(variant));
      if (!expected.length) return false;
      return reply.some((_, index) => expected.every((word, offset) => {
        const actual = reply[index + offset];
        if (word === actual) return true;
        if (practice.language !== "en" || !actual || word.length < 3 || actual.length < 3) return false;
        return actual + "s" === word || word + "s" === actual;
      }));
    });
    const uncertain = /^(?:no|yes|maybe|unknown|skip|stop|i don['’]t know|sí|si|oui|non|ja|nein|sim|não|peut-être|talvez|quizás|quizá|vielleicht)$/u;
    if (uncertain.test(bare)) return { feedback: "unclear" };
    return matches ? { feedback: "correct" }
      : { feedback: "incorrect", reviewAnswer: key.primary ?? key.details?.[questionIndex]?.variants?.[0] };
  }
  // Existing signed clients may omit the transcript-grounding marker.
  if (key.reject?.map(words).map(stripArticle).includes(bare))
    return { feedback: "incorrect", reviewAnswer: key.primary };
  const rejected = key.details?.[questionIndex]?.reject ?? [];
  if (rejected.map(words).map(stripArticle).includes(bare))
    return { feedback: "incorrect", reviewAnswer: key.details[questionIndex].variants[0] };
  return { feedback: "unclear" };
}

export function mediaConfig(env) {
  try {
    const url = new URL(env.B2C_BRAIN_WHATSAPP_MEDIA_URL);
    if (url.protocol === "https:" && !url.username && !url.password && !url.port &&
        !url.search && !url.hash && url.pathname === "/api/brain-coach-scheduled-media" &&
        env.BC_STUDIO_SECRET?.length >= 32) return { url, key: env.BC_STUDIO_SECRET };
  } catch { /* Missing or malformed configuration. */ }
}

export function supportsWhatsAppWorkflow(info) {
  const edge = info?.workflow?.edges?.to_b2c_whatsapp;
  const variables = info?.conversation_config?.agent?.dynamic_variables?.dynamic_variable_placeholders;
  return info?.branch_id && info.branch_id === info.main_branch_id &&
    /^agtvrsn_[a-z0-9]+$/.test(info.version_id) &&
    info.workflow?.nodes?.[edge?.target]?.label === "B2C scheduled WhatsApp (exercise engine)" &&
    info.workflow?.nodes?.start_node?.edge_order?.[0] === "to_b2c_whatsapp" &&
    variables?.scheduled_whatsapp === "false" && Object.hasOwn(variables, "session_mode") &&
    Object.hasOwn(variables, "voice_exercises");
}

export async function openWhatsAppMedia(config, input, request = fetch, now = Date.now()) {
  const practiceHash = input.practice ? hash(JSON.stringify(input.practice)) : undefined;
  const raw = JSON.stringify({ ...input, contract: "scheduled-brain-coach-v1", issued: now,
    b2cPublicBooking: true, practiceHash });
  const result = await request(config.url, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(14000),
    headers: { "content-type": "application/json", "x-vyva-call-signature": "sha256=" + mac(config.key, raw) }, body: raw,
  });
  if (!result.ok) throw Error("WhatsApp voice worker unavailable");
  const reply = await result.json();
  if (reply.contract !== "scheduled-brain-coach-v1" || reply.b2cPublicBooking !== true ||
      reply.b2cSessionMode !== input.b2cSessionMode || reply.practiceHash !== practiceHash ||
      reply.voiceProvider?.agentId !== input.voiceProvider.agentId ||
      reply.voiceProvider?.versionId !== input.voiceProvider.versionId ||
      !sessionIdPattern.test(reply.sessionId) || typeof reply.answer !== "string" ||
      !reply.answer.startsWith("v=0") || reply.answer.length > 65536) throw Error("Invalid WhatsApp voice receipt");
  return reply;
}

export function verifyMediaEvent(key, kind, raw, signature, now = Date.now()) {
  if (!key || !Buffer.isBuffer(raw) || !digestPattern.test(signature ?? "") ||
      !timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(mac(key, kind + "-v1:" + raw.toString("utf8")), "hex")))
    return;
  try {
    const data = JSON.parse(raw.toString("utf8"));
    if (Number.isSafeInteger(data.issued) && Math.abs(now - data.issued) < 60000 &&
        digestPattern.test(data.occurrence) && sessionIdPattern.test(data.sessionId)) return data;
  } catch { /* Invalid signed event. */ }
}

// A verified-device link must be made to this exact private booking.
// A recurring booking retains its subject but a replacement never inherits it.
// No consent or identity is inferred here. The memory service checks both.
export function bookingMemorySubject(env, recipient, confirmed) {
  if (env.SCHEDULED_MEMORY_ENABLED !== "true" || typeof recipient !== "string" ||
      !digestPattern.test(recipient) || !Number.isSafeInteger(confirmed) || confirmed <= 0 ||
      !digestPattern.test(env.B2C_CHECKIN_SCHEDULE_KEY ?? "")) return {};
  const subject = createHmac("sha256", env.B2C_CHECKIN_SCHEDULE_KEY)
    .update("brain-whatsapp-booking-v1:" + recipient + ":" + confirmed).digest("hex");
  return subject === env.SCHEDULED_MEMORY_PILOT_SUBJECT ? { memorySubject: subject } : {};
}
