import crypto from "node:crypto";

export const HEALTH_PHONE_ID = "1415540394986232";
export type HealthInbound = { payload?: string; id: string; from: string; receivedAt: string; text: string; type: string; replyTo: string | null };
export type HealthDelivery = { id: string; recipient: string; status: "sent" | "delivered" | "read" | "failed"; at: string; callback?: string; errors: Array<{ code: number; title: string; details: string }> };
export const record = (v: unknown): Record<string, unknown> => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};
export function validHealthSignature(raw: Buffer, signature: string, secret: string) {
  if (!secret || !/^sha256=[a-f0-9]{64}$/.test(signature)) return false;
  const expected = crypto.createHmac("sha256", secret).update(raw).digest();
  return crypto.timingSafeEqual(expected, Buffer.from(signature.slice(7), "hex"));
}
export function healthInboundMessages(payload: unknown, phoneId = HEALTH_PHONE_ID, accountId?: string): HealthInbound[] {
  const root = record(payload);
  if (root.object !== "whatsapp_business_account") return [];
  const result: HealthInbound[] = [];
  for (const entry of Array.isArray(root.entry) ? root.entry : []) {
    if (accountId && record(entry).id !== accountId) continue;
    for (const change of Array.isArray(record(entry).changes) ? record(entry).changes as unknown[] : []) {
      const value = record(record(change).value);
      if (record(change).field !== "messages" || record(value.metadata).phone_number_id !== phoneId) continue;
      for (const item of Array.isArray(value.messages) ? value.messages : []) {
        const m = record(item);
        const time = typeof m.timestamp === "string" && /^\d{10}$/.test(m.timestamp) ? Number(m.timestamp) * 1000 : NaN;
        if (typeof m.id !== "string" || !/^wamid\.[A-Za-z0-9_+=/.-]{1,400}$/.test(m.id) || typeof m.from !== "string" || !/^\d{8,15}$/.test(m.from) || !Number.isFinite(time)) continue;
        const type = typeof m.type === "string" ? m.type : "unknown";
        const text = type === "text" ? record(m.text).body : type === "interactive" ? record(record(m.interactive).button_reply).title || record(record(m.interactive).list_reply).title : type === "button" ? record(m.button).text : "";
        result.push({ ...(type==="button"&&typeof record(m.button).payload==="string"&&/^(weekly|brain|wellness):/.test(String(record(m.button).payload))?{payload:String(record(m.button).payload)}:{}), id: m.id, from: `+${m.from}`, receivedAt: new Date(time).toISOString(), text: typeof text === "string" ? text.slice(0, 4000) : "", type, replyTo: typeof record(m.context).id === "string" ? String(record(m.context).id) : null });
      }
    }
  }
  return result;
}
export function healthDeliveryStatuses(payload: unknown, phoneId = HEALTH_PHONE_ID, accountId?: string): HealthDelivery[] {
  const root = record(payload);
  if (root.object !== "whatsapp_business_account") return [];
  const result: HealthDelivery[] = [];
  for (const entry of Array.isArray(root.entry) ? root.entry : []) {
    if (accountId && record(entry).id !== accountId) continue;
    for (const change of Array.isArray(record(entry).changes) ? record(entry).changes as unknown[] : []) {
      const value = record(record(change).value);
      if (record(change).field !== "messages" || record(value.metadata).phone_number_id !== phoneId) continue;
      for (const item of Array.isArray(value.statuses) ? value.statuses : []) {
        const s = record(item);
        if (typeof s.id !== "string" || !/^wamid\.[A-Za-z0-9_+=/.-]{1,400}$/.test(s.id) || typeof s.recipient_id !== "string" || !/^\d{8,15}$/.test(s.recipient_id) || typeof s.timestamp !== "string" || !/^\d{10}$/.test(s.timestamp) || !["sent","delivered","read","failed"].includes(String(s.status))) continue;
        const errors = (Array.isArray(s.errors) ? s.errors : []).slice(0,5).map(error => {
          const e = record(error);
          return {code: typeof e.code === "number" ? e.code : 0, title: String(e.title || "").slice(0,500), details: String(record(e.error_data).details || "").slice(0,1500)};
        });
        result.push({id:s.id, recipient:`+${s.recipient_id}`, status:s.status as HealthDelivery["status"], at:new Date(Number(s.timestamp)*1000).toISOString(),errors,
          ...(typeof s.biz_opaque_callback_data === "string" && s.biz_opaque_callback_data.startsWith("brain-dual:") &&
            s.biz_opaque_callback_data.length === 47 ? { callback: s.biz_opaque_callback_data } : {})});
      }
    }
  }
  return result;
}
export type HealthMenu = { version: 2; kind: string; choices: Record<string,string>; unmatched: "human_review" };
export function chooseHealthFollowup(text: string, storedLanguage?: string | null, context?: "welcome" | "module_information" | HealthMenu) {
  const languagePatterns: Record<string, RegExp> = {
    fr: /(?<!\p{L})(bonjour|combien|coute|prix|souhaite|voudrais|merci|rappels|médicaments|mémoire|signes vitaux|symptômes)(?!\p{L})/iu,
    es: /(?<!\p{L})(hola|cuanto|cuesta|precio|quiero|quisiera|gracias|recordatorios|medicación|constantes vitales|síntomas|suscripción)(?!\p{L})/iu,
    en: /(?<!\p{L})(hello|how much|price|would|please|thanks|reminders|medication|memory|vital signs|symptoms|subscription)(?!\p{L})/iu,
    de: /(?<!\p{L})(hallo|kostet|preis|möchte|bitte|danke|erinnerungen|medikamente|gedächtnis|vitalwerte|symptome|abonnements)(?!\p{L})/iu,
    pt: /(?<!\p{L})(olá|quanto custa|preço|gostaria|obrigado|obrigada|lembretes|medicação|memória|sinais vitais|subscrição)(?!\p{L})/iu,
  };
  const matches = Object.keys(languagePatterns).filter(l => languagePatterns[l].test(text));
  const unsupportedScript = /[^\p{Script=Latin}\p{M}\p{N}\p{P}\p{S}\p{Z}\s]/u.test(text);
  const language = !unsupportedScript && matches.length === 1 ? matches[0] : !unsupportedScript && matches.length === 0 && storedLanguage && languagePatterns[storedLanguage] ? storedLanguage : "und";
  const languageSource = matches.length === 1 ? "message" : "stored_submission";
  const optOut = /^\s*(stop|unsubscribe|arrêter|desuscribir|cancelar mensajes|abmelden|cancelar mensagens)\b/iu.test(text) || /ne m['’]envoyez plus|no (me )?(env[ií]en|manden) m[aá]s|do not (message|contact)|don['’]t (message|contact)|keine (weiteren )?nachrichten|n[aã]o (me )?envie mais/iu.test(text);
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
  if (subscription) suffix = "subscription";
  // Closed choices use the menu actually sent, never a global number mapping.
  // Long questions containing a module/price keyword must not become canned replies.
  const clean=text.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[?!.,:;¡¿]/g,"").replace(/\s+/g," ").trim();
  const priceQuestions=/^(combien (ca |cela )?coute|quel (est le )?prix|cuanto cuesta|que precio tiene|how much( does it cost)?|what (is the price|does it cost)|was kostet (es|das)|wie viel kostet (es|das)|quanto custa|qual (e )?o preco)$/;
  const shortPrice=/^(prix|tarifs?|pricing|prices?|precios?|preise?|preco|precos|abonnements?|subscription|suscripcion|subscricao)$/;
  const closed = typeof context === "object" && context.version===2;
  let reviewReason:string|null=null;
  if(closed){
    let action=context.choices[clean];
    if(!action && context.kind==="subscription") action=({essential:"plan_selected_essential",plus:"plan_selected_plus",premium:"plan_selected_premium",custom:"custom_review","sur mesure":"custom_review","a medida":"custom_review",individuell:"custom_review"} as Record<string,string>)[clean];
    if(!action && (priceQuestions.test(clean)||shortPrice.test(clean))) action="subscription";
    if(action && /^(subscription|module_information|module_(conversations_interests|memory_attention|medication_routines|symptoms|vitals|regular_checkins)|plan_selected_(essential|plus|premium))$/.test(action)) suffix=action;
    else {suffix=null;reviewReason=action==="custom_review"?"custom_plan_requested":action?"human_review_requested":"unmatched_closed_choice";}
  } else {
    // Legacy menus remain compatible, but recognise only bounded requests.
    const request=clean.replace(/^(bonjour|hola|hello|hallo|ola)\s*/,"").replace(/^(je souhaite |je voudrais |quiero saber mas sobre (los |las )?|please explain |ich mochte mehr uber |gostaria de saber sobre )/,"").replace(/^(les |le |la |los |las )/,"").replace(/ erfahren$/,"");
    const aliases=/^(signes vitaux|sinais vitais|vital signs|constantes vitales|vitalwerte|symptoms|symptomes|sintomas|symptome|memory and attention|memoire et attention|memoria y atencion|memoria e atencao|gedachtnis|medication reminders|rappels de medicaments|recordatorios de medicacion|medikamente|lembretes de medicacao|conversations (and sports|et sport)|conversaciones y deporte|conversas e desporto|gesprache und sport|regular check-in calls|appels reguliers|llamadas periodicas|regelmaßige anrufe|chamadas regulares)$/;
    if(!/^\d[.!]?$/.test(text.trim()) && !aliases.test(request) && !priceQuestions.test(clean) && !shortPrice.test(clean)) suffix=null;
    if(priceQuestions.test(clean)||shortPrice.test(clean)) suffix="subscription";
    if(context==="welcome" && clean==="3"){suffix=null;reviewReason="human_review_requested";}
  }
  const reasons = [optOut ? "opt_out" : "", language === "und" ? "language_needs_review" : "", !suffix && !optOut ? reviewReason||"intent_needs_review" : ""].filter(Boolean);
  return { language, languageSource, optOut, reasons, templateTitle: suffix && !reasons.length ? `web_visit_${suffix}_b2c_${language}` : null };
}
