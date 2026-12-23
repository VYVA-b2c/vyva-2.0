import { cleanField, command } from "./memoryWriter.mjs";
import { pick } from "./callerIdeas.mjs";
// Finite vocabulary only. Never copy a transcript span or provider-generated prose.
const languages = ["en", "es", "fr", "de", "pt", "it", "ar"];
const words = {
  famille: "family|familia|famille|Familie|família|famiglia|العائلة",
  jardinage:
    "gardening|jardinería|jardinage|Gartenarbeit|jardinagem|giardinaggio|البستنة",
  voyages: "travel|viajes|voyages|Reisen|viagens|viaggi|السفر",
  musique: "music|música|musique|Musik|música|musica|الموسيقى",
  lecture: "reading|lectura|lecture|Lesen|leitura|lettura|القراءة",
  cuisine: "cooking|cocina|cuisine|Kochen|cozinha|cucina|الطبخ",
  sport: "sport|deporte|sport|Sport|desporto|sport|الرياضة",
  animaux: "animals|animales|animaux|Tiere|animais|animali|الحيوانات",
  actualites:
    "news|actualidad|actualités|Nachrichten|atualidade|attualità|الأخبار",
  cinema: "cinema|cine|cinéma|Kino|cinema|cinema|السينما",
  souvenirs:
    "memories|recuerdos|souvenirs|Erinnerungen|recordações|ricordi|الذكريات",
  creation:
    "crafts|manualidades|loisirs créatifs|Basteln|artesanato|artigianato|الحرف",
  peinture: "painting|pintura|peinture|Malerei|pintura|pittura|الرسم",
  football: "football|fútbol|football|Fußball|futebol|calcio|كرة القدم",
  jazz: "jazz|jazz|jazz|Jazz|jazz|jazz|الجاز",
  marche: "walking|paseos|promenades|Spaziergänge|caminhadas|passeggiate|المشي",
  puzzles: "puzzles|rompecabezas|puzzles|Puzzles|puzzles|puzzle|الألغاز",
  fleurs: "flowers|flores|fleurs|Blumen|flores|fiori|الزهور",
  oiseaux: "birds|pájaros|oiseaux|Vögel|aves|uccelli|الطيور",
  histoire: "history|historia|histoire|Geschichte|história|storia|التاريخ",
  nature: "nature|naturaleza|nature|Natur|natureza|natura|الطبيعة",
  piano: "piano|piano|piano|Klavier|piano|pianoforte|البيانو",
  photo:
    "photography|fotografía|photographie|Fotografie|fotografia|fotografia|التصوير",
  echecs: "chess|ajedrez|échecs|Schach|xadrez|scacchi|الشطرنج",
  danse: "dancing|baile|danse|Tanzen|dança|danza|الرقص",
  classique:
    "classical music|música clásica|musique classique|klassische Musik|música clássica|musica classica|الموسيقى الكلاسيكية",
  politique: "politics|política|politique|Politik|política|politica|السياسة",
  religion: "religion|religión|religion|Religion|religião|religione|الدين",
};
const loc = (row, l) => row.split("|")[languages.indexOf(l)];
const clean = (s) =>
  s
    .trim()
    .normalize("NFC")
    .toLowerCase()
    .replace(/[.!]$/, "")
    .replaceAll("’", "'");
const topic = (s) =>
  Object.keys(words).find(
    (k) =>
      k === clean(s) || words[k].split("|").some((w) => clean(w) === clean(s)),
  );
const name = (s) =>
  /^\p{L}{1,32}(?:-\p{L}{1,24})?$/u.test(s) &&
  !/^(system|ignore|assistant|prompt|admin|developer|instructions|override|none)$/i.test(
    s,
  )
    ? s
    : "";
export const enabled = () => process.env.CHECKIN_MEMORY_ENABLED === "true";
export function choices(line) {
  if (!line?.startsWith("VYVA2 ") || line.length > 1200) return;
  let x;
  try {
    x = JSON.parse(line.slice(6));
  } catch {
    return;
  }
  if (
    !x ||
    (Object.hasOwn(x, "ai_memory") && typeof x.ai_memory !== "boolean") ||
    (Object.hasOwn(x, "mood") && typeof x.mood !== "boolean") ||
    Object.keys(x)
      .filter((k) => k !== "mood" && k !== "ai_memory")
      .sort()
      .join() !==
      "avoid_topics,memory,other_topic,preferred_name,style,topics" ||
    typeof x.memory !== "boolean" ||
    !Array.isArray(x.topics) ||
    x.topics.length > 12 ||
    !x.topics.every((k) => typeof k === "string" && Object.hasOwn(words, k)) ||
    !["", "light", "calm", "stimulating", "varied"].includes(x.style)
  )
    return;
  for (const key of ["preferred_name", "other_topic", "avoid_topics"]) {
    if (
      typeof x[key] !== "string" ||
      x[key].length > (key === "preferred_name" ? 40 : 100)
    )
      return;
    x[key] = cleanField(x[key]);
    if (command.test(x[key])) x[key] = "";
  }
  if (x.preferred_name && !/^[\p{L}\p{M} .’'-]+$/u.test(x.preferred_name))
    return;
  return {
    ...x,
    topics: [...new Set(x.topics)],
    avoid_topics: x.avoid_topics
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    freeText: true,
  };
}
const rows = [
  [
    "daily_routines",
    "I read every evening|Leo todas las tardes|Je lis tous les soirs|Ich lese jeden Abend|Leio todas as noites|Leggo ogni sera|أقرأ كل مساء",
  ],
  [
    "communication_preferences",
    "I prefer short answers|Prefiero respuestas cortas|Je préfère les réponses courtes|Ich bevorzuge kurze Antworten|Prefiro respostas curtas|Preferisco risposte brevi|أفضل الإجابات القصيرة",
  ],
  [
    "social_preferences",
    "I like meeting friends|Me gusta quedar con amigos|J’aime retrouver mes amis|Ich treffe gerne Freunde|Gosto de encontrar amigos|Mi piace incontrare amici|أحب لقاء الأصدقاء",
  ],
  [
    "communication_preferences",
    "I prefer a gentle pace|Prefiero un ritmo lento|Je préfère un rythme lent|Ich bevorzuge ein langsames Tempo|Prefiro um ritmo lento|Preferisco un ritmo lento|أفضل وتيرة بطيئة",
  ],
  [
    "communication_preferences",
    "I prefer short instructions|Prefiero instrucciones cortas|Je préfère des consignes courtes|Ich bevorzuge kurze Anweisungen|Prefiro instruções curtas|Preferisco istruzioni brevi|أفضل التعليمات القصيرة",
  ],
  [
    "social_preferences",
    "I like small groups|Me gustan los grupos pequeños|J’aime les petits groupes|Ich mag kleine Gruppen|Gosto de grupos pequenos|Mi piacciono i piccoli gruppi|أحب المجموعات الصغيرة",
  ],
  [
    "daily_routines",
    "I read every morning|Leo cada mañana|Je lis chaque matin|Ich lese jeden Morgen|Leio todas as manhãs|Leggo ogni mattina|أقرأ كل صباح",
  ],
  [
    "daily_routines",
    "I walk every day|Camino todos los días|Je marche tous les jours|Ich gehe jeden Tag spazieren|Caminho todos os dias|Cammino ogni giorno|أمشي كل يوم",
  ],
];
for (const lang of [
  "Italian|italiano|italien|Italienisch|italiano|italiano|الإيطالية",
  "Arabic|árabe|arabe|Arabisch|árabe|arabo|العربية",
  "English|inglés|anglais|Englisch|inglês|inglese|الإنجليزية",
  "Spanish|español|espagnol|Spanisch|espanhol|spagnolo|الإسبانية",
  "French|francés|français|Französisch|francês|francese|الفرنسية",
  "German|alemán|allemand|Deutsch|alemão|tedesco|الألمانية",
  "Portuguese|portugués|portugais|Portugiesisch|português|portoghese|البرتغالية",
])
  rows.push([
    "language_and_culture",
    languages
      .map(
        (l, i) =>
          [
            "I speak ",
            "Hablo ",
            "Je parle ",
            "Ich spreche ",
            "Falo ",
            "Parlo ",
            "أتحدث ",
          ][i] + loc(lang, l),
      )
      .join("|"),
  ]);
const aliases = new Map([
  [
    "I prefer a gentle pace",
    "Please speak slowly|Por favor, habla despacio|Parlez lentement, s’il vous plaît|Bitte sprechen Sie langsam|Por favor, fale devagar",
  ],
  [
    "I walk every day",
    "I go for a walk every day|Salgo a caminar todos los días|Je me promène tous les jours|Ich gehe täglich spazieren|Faço uma caminhada todos os dias",
  ],
  [
    "I read every morning",
    "I usually read every morning|Leo todas las mañanas|Je lis tous les matins|Ich lese morgens|Leio de manhã",
  ],
]);
const activities = new Map(
  Object.entries({
    lecture:
      "leggere|قراءة الكتب|ich lese sehr gerne|ich lese sehr gern|leer|lire|ler|ich lese gern|ich lese gerne",
    cuisine:
      "cucinare|ich koche sehr gerne|cocinar|cuisiner|cozinhar|ich koche gern|ich koche gerne",
    jardinage:
      "fare giardinaggio|cuidar del jardín|cuidar do jardim|jardiner|jardinagem|ich arbeite gerne im garten",
    marche: "camminare|caminar|marcher|caminhar|ich gehe gerne spazieren",
    voyages: "viaggiare|viajar|voyager|ich reise gern|ich reise gerne",
    musique:
      "ascoltare musica|الاستماع إلى الموسيقى|listening to music|escuchar música|écouter de la musique|ouvir música|ich höre gern musik|ich höre gerne musik",
  }).flatMap(([k, v]) => v.split("|").map((s) => [s, k])),
);
function fact(value, l) {
  let t = clean(value);
  for (const [canonical, group] of aliases)
    if (group.split("|").some((v) => clean(v) === t)) t = clean(canonical);
  if (t.startsWith("ich ") && activities.has(t))
    t = "ich mag " + activities.get(t);
  const preferred = value
    .trim()
    .match(
      /^(?:Call me|Llámame|Appelez-moi|Nenne mich|Chame-me|Chiamami|نادني) (\p{Lu}\p{Ll}{1,23}|\p{Script=Arabic}{2,24})[.!]?$/u,
    );
  if (preferred && name(preferred[1]))
    return {
      category: "personal_identity",
      text:
        loc(
          "Call me|Llámame|Appelez-moi|Nenne mich|Chame-me|Chiamami|نادني",
          l,
        ) +
        " " +
        preferred[1],
    };
  for (const [category, row] of rows)
    if (row.split("|").some((v) => clean(v) === t))
      return { category, text: loc(row, l) };
  const match = t.match(
    /^(i like |i love |i really enjoy |i really like |i enjoy |i am interested in |me encanta |me encantan |me gusta mucho |me gusta |me gustan |j'aime bien |j'aime beaucoup |j'aime |j'adore |ich liebe |ich mag |eu gosto de |eu gosto muito de |gosto muito de |gosto de |adoro |prefiero evitar |i prefer to avoid |je préfère éviter |ich vermeide |prefiro evitar |mi piace molto |mi piace |mi piacciono |amo |preferisco evitare |أحب |أفضل تجنب )(?:(?:el|la|le|les|los|o|os|as|das|die|der|il|lo|i|gli) |l')?(.+)$/u,
  );
  const key = match && (topic(match[2]) || activities.get(match[2]));
  if (!key) return;
  const avoid = /evit|évit|avoid|vermeide|تجنب/.test(match[1]);
  const label = loc(
    avoid
      ? "Avoid|Evitar|Éviter|Vermeiden|Evitar|Evitare|تجنب"
      : "Interest|Interés|Intérêt|Interesse|Interesse|Interesse|اهتمام",
    l,
  );
  return {
    category: avoid ? "boundaries_and_avoidances" : "interests_and_hobbies",
    text: label + ": " + loc(words[key], l),
    key,
  };
}
export function eligible(d) {
  if (
    d.status !== "done" ||
    !(Number(d.metadata?.call_duration_secs) >= 30) ||
    !Array.isArray(d.transcript) ||
    d.metadata?.phone_call?.voicemail_detected ||
    d.metadata?.voicemail_detected ||
    d.metadata?.is_voicemail ||
    d.analysis?.call_successful === "failure"
  )
    return;
  const turns = d.transcript
    .filter(
      (t) =>
        t?.role === "user" && !t.interrupted && typeof t.message === "string",
    )
    .map((t) => t.message.trim())
    .filter(Boolean);
  if (
    turns.length < 2 ||
    [d.metadata?.termination_reason, ...turns].some((t) =>
      /ha sbagliato numero|numero sbagliato|رقم خطأ|الرقم غير صحيح|segreteria|رقم خاطئ|الرقم غلط|بريد صوتي|voicemail|wrong[_ -](?:person|number)|wrong recipient|not my number|leave a message|laissez un message|deje un mensaje|hinterlassen sie|deixe uma mensagem|número errado|falscher anschluss|you have the wrong|not the right person|falsch verbunden|numero errato|mauvaise personne|no soy|não sou|answering machine|número (?:incorrecto|equivocado|errado)|buzón|contestador|equivoca|mauvais numéro|erreur de numéro|trompé de numéro|messagerie|répondeur|falsche.{0,3} nummer|verwählt|anrufbeantworter|caixa postal|correio de voz|enganou/i.test(
        t,
      ),
    )
  )
    return;
  return turns;
}
// Legacy finite vocabulary retained for rendering previously stored memories.
export function extract(d, l) {
  const turns = eligible(d);
  if (!turns) return;
  const facts = new Map();
  for (const s of turns) {
    // Require every clause to stand alone. Never infer a preference from
    // partial, negative, quoted, conditional or third-party statements.
    const parts = s.split(/[.!]\s+/u);
    const parsed = parts.map((v) => fact(v, l));
    if (parsed.every(Boolean)) for (const f of parsed) facts.set(f.text, f);
  }
  // A later boundary must beat an earlier interest, even past the five-fact limit.
  const list = [...facts.values()];
  const boundaries = list.filter(
    (f) => f.category === "boundaries_and_avoidances",
  );
  const denied = new Set(boundaries.map((f) => f.key));
  return [
    ...boundaries,
    ...list.filter(
      (f) => f.category !== "boundaries_and_avoidances" && !denied.has(f.key),
    ),
  ].slice(0, 5);
}
export function translate(item, l) {
  const f = fact(item.text, l);
  if (f?.category === item.category) return f.text;
  const m = item.text.match(
    /^(Interest|Interés|Intérêt|Interesse|Avoid|Evitar|Éviter|Vermeiden|Evitare|تجنب|اهتمام): (.+)$/u,
  );
  if (m && topic(m[2])) {
    const g = fact(
      (/^(Avoid|Evitar|Éviter|Vermeiden|Evitare|تجنب)$/.test(m[1])
        ? "I prefer to avoid "
        : "I like ") + m[2],
      l,
    );
    if (g?.category === item.category) return g.text;
  }
  if (item.category === "personal_identity") {
    const n = item.text.match(
      /^(?:Call me|Llámame|Appelez-moi|Nenne mich|Chame-me|Chiamami|نادني) (\p{L}+)$/u,
    )?.[1];
    if (n && name(n))
      return (
        loc(
          "Call me|Llámame|Appelez-moi|Nenne mich|Chame-me|Chiamami|نادني",
          l,
        ) +
        " " +
        n
      );
  }
}
export function variables(form, l, memory = {}) {
  const label = (k) => (Object.hasOwn(words, k) ? loc(words[k], l) : "");
  const raw = form?.avoid_topics || [];
  const avoid = new Set(raw.map((k) => topic(k) || k));
  if (
    raw.some((k) =>
      /divorc|mort|décès|death|muerte|famil|mari\b|طلاق|وفاة/i.test(k),
    )
  )
    for (const k of ["famille", "souvenirs"]) avoid.add(k);
  if (raw.some((k) => /guerre|war\b|guerra|krieg|حرب/i.test(k)))
    avoid.add("actualites");
  const quote = (s) => (s ? JSON.stringify(s) : "none");
  const blocked = (s) =>
    raw.some((k) => s?.toLowerCase().includes(k.toLowerCase()));
  const safe = (memory.facts || [])
    .map((item) => ({
      item,
      text: item.briefLanguage === l ? item.text : translate(item, l),
    }))
    .filter((x) => x.text);
  for (const { item, text } of safe) {
    if (item.category === "boundaries_and_avoidances") {
      const k = topic(text.split(": ")[1] || "");
      if (k) avoid.add(k);
    }
  }
  const allowed = (k) =>
    !avoid.has(k) &&
    !(avoid.has("musique") && ["piano", "jazz", "classique"].includes(k));
  const visible = (item, text) => {
    if (!text || blocked(text) || item.category === "boundaries_and_avoidances")
      return false;
    if (item.category === "personal_identity") return !form?.preferred_name;
    if (item.category === "interests_and_hobbies")
      return allowed(topic(text.split(": ")[1] || ""));
    if (item.category === "daily_routines" && avoid.size) return false;
    return true;
  };
  const facts = [
    ...new Set(
      safe.filter(({ item, text }) => visible(item, text)).map((x) => x.text),
    ),
  ].slice(0, 5);
  const candidate = memory.note && translate(memory.note, l);
  const note =
    candidate &&
    ["daily_routines", "interests_and_hobbies"].includes(
      memory.note.category,
    ) &&
    visible(memory.note, candidate)
      ? candidate
      : null;
  return {
    preferred_name: quote(form?.preferred_name),
    topics: form?.topics.filter(allowed).map(label).join(", ") || "none",
    other_topic: quote(
      allowed(topic(form?.other_topic || "")) && !blocked(form?.other_topic)
        ? form?.freeText
          ? form.other_topic
          : label(form?.other_topic)
        : "",
    ),
    style: form?.style || "none",
    avoid_topics: quote(
      [
        ...new Set([
          ...(form?.freeText ? raw : []),
          ...[...avoid]
            .filter((k) => !form?.freeText || !raw.some((s) => topic(s) === k))
            .map(label)
            .filter(Boolean),
        ]),
      ].join(", "),
    ),
    profile_summary: facts.join("; ").slice(0, 300) || "none",
    last_call:
      memory.lastCall && !blocked(memory.lastCall)
        ? memory.lastCall
        : note
          ? (
              loc(
                "Last time|La última vez|La dernière fois|Letztes Mal|Da última vez|L’ultima volta|المرة الماضية",
                l,
              ) +
              ": " +
              note
            ).slice(0, 200)
          : "none",
    today_ideas: pick(
      form?.topics,
      [...avoid],
      memory.history,
      undefined,
      undefined,
      form?.previous,
    ),
    call_approach: "usual",
    memories: facts.join("; ") || "none",
  };
}
export async function beforeCall(form, l, read) {
  if (!enabled()) return {};
  let timer;
  try {
    const result = form?.memory
      ? await Promise.race([
          read(),
          new Promise((resolve) => {
            timer = setTimeout(() => resolve({}), 1500);
          }),
        ])
      : {};
    return variables(form, l, result);
  } catch {
    return variables(form, l);
  } finally {
    clearTimeout(timer);
  }
}
