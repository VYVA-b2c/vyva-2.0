import crypto from "node:crypto";

export const HEALTH_PHONE_ID = "1415540394986232";
export type HealthInbound = { id: string; from: string; receivedAt: string; text: string; type: string; replyTo: string | null };
const object = (v: unknown): Record<string, unknown> => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};
export function validHealthSignature(raw: Buffer, signature: string, secret: string) {
  if (!secret || !/^sha256=[a-f0-9]{64}$/.test(signature)) return false;
  const expected = crypto.createHmac("sha256", secret).update(raw).digest();
  return crypto.timingSafeEqual(expected, Buffer.from(signature.slice(7), "hex"));
}
export function healthInboundMessages(payload: unknown): HealthInbound[] {
  const root = object(payload);
  if (root.object !== "whatsapp_business_account") return [];
  const result: HealthInbound[] = [];
  for (const entry of Array.isArray(root.entry) ? root.entry : []) {
    for (const change of Array.isArray(object(entry).changes) ? object(entry).changes as unknown[] : []) {
      const value = object(object(change).value);
      if (object(change).field !== "messages" || object(value.metadata).phone_number_id !== HEALTH_PHONE_ID) continue;
      for (const item of Array.isArray(value.messages) ? value.messages : []) {
        const m = object(item);
        const time = typeof m.timestamp === "string" && /^\d{10}$/.test(m.timestamp) ? Number(m.timestamp) * 1000 : NaN;
        if (typeof m.id !== "string" || !/^wamid\.[A-Za-z0-9_+=/.-]{1,400}$/.test(m.id) || typeof m.from !== "string" || !/^\d{8,15}$/.test(m.from) || !Number.isFinite(time)) continue;
        const type = typeof m.type === "string" ? m.type : "unknown";
        const text = type === "text" ? object(m.text).body : type === "interactive" ? object(object(m.interactive).button_reply).title || object(object(m.interactive).list_reply).title : type === "button" ? object(m.button).text : "";
        result.push({ id: m.id, from: `+${m.from}`, receivedAt: new Date(time).toISOString(), text: typeof text === "string" ? text.slice(0, 4000) : "", type, replyTo: typeof object(m.context).id === "string" ? String(object(m.context).id) : null });
      }
    }
  }
  return result;
}
export function chooseHealthFollowup(text: string, storedLanguage?: string | null, context?: "welcome" | "module_information") {
  const languagePatterns: Record<string, RegExp> = {
    fr: /\b(bonjour|souhaite|voudrais|merci|rappels|médicaments|mémoire|signes vitaux|symptômes|abonnement)\b/iu,
    es: /\b(hola|quiero|quisiera|gracias|recordatorios|medicación|constantes vitales|síntomas|suscripción)\b/iu,
    en: /\b(hello|would|please|thanks|reminders|medication|memory|vital signs|symptoms|subscription)\b/iu,
    de: /\b(hallo|möchte|bitte|danke|erinnerungen|medikamente|gedächtnis|vitalwerte|symptome|abonnement)\b/iu,
    pt: /\b(olá|gostaria|obrigado|obrigada|lembretes|medicação|memória|sinais vitais|subscrição)\b/iu,
  };
  const matches = Object.keys(languagePatterns).filter(l => languagePatterns[l].test(text));
  const unsupportedScript = /[^\p{Script=Latin}\p{M}\p{N}\p{P}\p{S}\p{Z}\s]/u.test(text);
  const language = !unsupportedScript && matches.length === 1 ? matches[0] : !unsupportedScript && matches.length === 0 && storedLanguage && languagePatterns[storedLanguage] ? storedLanguage : "und";
  const languageSource = matches.length === 1 ? "message" : "stored_submission";
  const optOut = /^\s*(stop|unsubscribe|arrêter|desuscribir|cancelar mensajes|abmelden|cancelar mensagens)\b/iu.test(text);
  const kinds: Array<[string, RegExp]> = [
    ["vitals", /vital|vitaux|vitais|constantes/iu], ["symptoms", /sympt|síntom|sintom/iu],
    ["medication_routines", /médic|medic|medik|rappel|reminder|recordatorio|lembrete|routine|rotina/iu],
    ["memory_attention", /mémo|memo|memó|gedächtnis|attention|atenção|atención/iu],
    ["conversations_interests", /conversation|conversa|interes|intér|sport|music|musique|gespräch/iu],
    ["regular_checkins", /check.?in|prendre.*nouvelles|appel.*régulier|regular.*call|llamada|anruf|chamada/iu],
  ];
  const selected = kinds.filter(([, pattern]) => pattern.test(text));
  let suffix: string | null = selected.length === 1 ? `module_${selected[0][0]}` : null;
  if (context === "module_information" && /^\s*[1-6][.!]?\s*$/.test(text)) suffix = `module_${["conversations_interests","memory_attention","medication_routines","symptoms","vitals","regular_checkins"][Number(text.trim().charAt(0))-1]}`;
  if (context === "welcome" && /^\s*2[.!]?\s*$/.test(text)) suffix = "module_information";
  if (context === "welcome" && /^\s*3[.!]?\s*$/.test(text)) suffix = "other_need";
  const subscription = context === "welcome" && /^\s*1[.!]?\s*$/.test(text) || /abonnement|subscri|suscrip|pricing|tarif|package|preis/iu.test(text);
  const reasons = [optOut ? "opt_out" : "", language === "und" ? "language_needs_review" : "", subscription ? "subscription_packages_need_human_review" : "", !suffix && !subscription && !optOut ? "intent_needs_review" : ""].filter(Boolean);
  return { language, languageSource, optOut, reasons, templateTitle: suffix && !reasons.length ? `web_visit_${suffix}_b2c_${language}` : null };
}
