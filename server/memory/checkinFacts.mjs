// Finite vocabulary only. Never copy a transcript span or provider-generated prose.
const languages = ["en", "es", "fr", "de", "pt"];
const words = {
  famille: "family|familia|famille|Familie|família",
  jardinage: "gardening|jardinería|jardinage|Gartenarbeit|jardinagem",
  voyages: "travel|viajes|voyages|Reisen|viagens",
  musique: "music|música|musique|Musik|música",
  lecture: "reading|lectura|lecture|Lesen|leitura",
  cuisine: "cooking|cocina|cuisine|Kochen|cozinha",
  sport: "sport|deporte|sport|Sport|desporto",
  animaux: "animals|animales|animaux|Tiere|animais",
  actualites: "news|actualidad|actualités|Nachrichten|atualidade",
  cinema: "cinema|cine|cinéma|Kino|cinema",
  souvenirs: "memories|recuerdos|souvenirs|Erinnerungen|recordações",
  creation: "crafts|manualidades|loisirs créatifs|Basteln|artesanato",
  peinture: "painting|pintura|peinture|Malerei|pintura",
  football: "football|fútbol|football|Fußball|futebol",
  jazz: "jazz|jazz|jazz|Jazz|jazz",
  marche: "walking|paseos|promenades|Spaziergänge|caminhadas",
  puzzles: "puzzles|rompecabezas|puzzles|Puzzles|puzzles",
  fleurs: "flowers|flores|fleurs|Blumen|flores",
  oiseaux: "birds|pájaros|oiseaux|Vögel|aves",
  histoire: "history|historia|histoire|Geschichte|história",
  nature: "nature|naturaleza|nature|Natur|natureza",
  piano: "piano|piano|piano|Klavier|piano",
  photo: "photography|fotografía|photographie|Fotografie|fotografia",
  echecs: "chess|ajedrez|échecs|Schach|xadrez",
  danse: "dancing|baile|danse|Tanzen|dança",
  classique:
    "classical music|música clásica|musique classique|klassische Musik|música clássica",
  politique: "politics|política|politique|Politik|política",
  religion: "religion|religión|religion|Religion|religião",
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
    Object.keys(x).sort().join() !==
      "avoid_topics,memory,other_topic,preferred_name,style,topics" ||
    typeof x.memory !== "boolean" ||
    !Array.isArray(x.topics) ||
    x.topics.length > 12 ||
    !x.topics.every((k) => typeof k === "string" && Object.hasOwn(words, k)) ||
    !["", "light", "calm", "stimulating", "varied"].includes(x.style)
  )
    return;
  for (const field of [x.preferred_name, x.other_topic, x.avoid_topics])
    if (
      typeof field !== "string" ||
      field.length > 100 ||
      /[\p{C}]/u.test(field)
    )
      return;
  return {
    ...x,
    preferred_name: name(x.preferred_name.trim()),
    topics: [...new Set(x.topics)],
    other_topic: topic(x.other_topic) || "",
    avoid_topics: x.avoid_topics.split(",").map(topic).filter(Boolean),
  };
}
const rows = [
  [
    "daily_routines",
    "I read every evening|Leo todas las tardes|Je lis tous les soirs|Ich lese jeden Abend|Leio todas as noites",
  ],
  [
    "communication_preferences",
    "I prefer short answers|Prefiero respuestas cortas|Je préfère les réponses courtes|Ich bevorzuge kurze Antworten|Prefiro respostas curtas",
  ],
  [
    "social_preferences",
    "I like meeting friends|Me gusta quedar con amigos|J’aime retrouver mes amis|Ich treffe gerne Freunde|Gosto de encontrar amigos",
  ],
  [
    "communication_preferences",
    "I prefer a gentle pace|Prefiero un ritmo lento|Je préfère un rythme lent|Ich bevorzuge ein langsames Tempo|Prefiro um ritmo lento",
  ],
  [
    "communication_preferences",
    "I prefer short instructions|Prefiero instrucciones cortas|Je préfère des consignes courtes|Ich bevorzuge kurze Anweisungen|Prefiro instruções curtas",
  ],
  [
    "social_preferences",
    "I like small groups|Me gustan los grupos pequeños|J’aime les petits groupes|Ich mag kleine Gruppen|Gosto de grupos pequenos",
  ],
  [
    "daily_routines",
    "I read every morning|Leo cada mañana|Je lis chaque matin|Ich lese jeden Morgen|Leio todas as manhãs",
  ],
  [
    "daily_routines",
    "I walk every day|Camino todos los días|Je marche tous les jours|Ich gehe jeden Tag spazieren|Caminho todos os dias",
  ],
];
for (const lang of [
  "English|inglés|anglais|Englisch|inglês",
  "Spanish|español|espagnol|Spanisch|espanhol",
  "French|francés|français|Französisch|francês",
  "German|alemán|allemand|Deutsch|alemão",
  "Portuguese|portugués|portugais|Portugiesisch|português",
])
  rows.push([
    "language_and_culture",
    languages
      .map(
        (l, i) =>
          ["I speak ", "Hablo ", "Je parle ", "Ich spreche ", "Falo "][i] +
          loc(lang, l),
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
    lecture: "leer|lire|ler|ich lese gern|ich lese gerne",
    cuisine: "cocinar|cuisiner|cozinhar|ich koche gern|ich koche gerne",
    jardinage: "jardiner|jardinagem|ich arbeite gerne im garten",
    marche: "caminar|marcher|caminhar|ich gehe gerne spazieren",
    voyages: "viajar|voyager|ich reise gern|ich reise gerne",
    musique:
      "listening to music|escuchar música|écouter de la musique|ouvir música|ich höre gern musik|ich höre gerne musik",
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
      /^(?:Call me|Llámame|Appelez-moi|Nenne mich|Chame-me) (\p{Lu}\p{Ll}{1,23})[.!]?$/u,
    );
  if (preferred && name(preferred[1]))
    return {
      category: "personal_identity",
      text:
        loc("Call me|Llámame|Appelez-moi|Nenne mich|Chame-me", l) +
        " " +
        preferred[1],
    };
  for (const [category, row] of rows)
    if (row.split("|").some((v) => clean(v) === t))
      return { category, text: loc(row, l) };
  const match = t.match(
    /^(i like |i love |i really like |i enjoy |i am interested in |me encanta |me encantan |me gusta mucho |me gusta |me gustan |j'aime |j'adore |j'aime beaucoup |ich liebe |ich mag |gosto muito de |gosto de |adoro |prefiero evitar |i prefer to avoid |je préfère éviter |ich vermeide |prefiro evitar )(?:(?:el|la|le|les|los|o|os|as|das|die|der) |l')?(.+)$/u,
  );
  const key = match && (topic(match[2]) || activities.get(match[2]));
  if (!key) return;
  const avoid = /evit|évit|avoid|vermeide/.test(match[1]);
  const label = loc(
    avoid
      ? "Avoid|Evitar|Éviter|Vermeiden|Evitar"
      : "Interest|Interés|Intérêt|Interesse|Interesse",
    l,
  );
  return {
    category: avoid ? "boundaries_and_avoidances" : "interests_and_hobbies",
    text: label + ": " + loc(words[key], l),
    key,
  };
}
export function extract(d, l) {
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
      /voicemail|wrong[_ -](?:person|number)|wrong recipient|not my number|leave a message|laissez un message|deje un mensaje|hinterlassen sie|deixe uma mensagem|número errado|falscher anschluss|you have the wrong|not the right person|falsch verbunden|numero errato|mauvaise personne|no soy|não sou|answering machine|número (?:incorrecto|equivocado|errado)|buzón|contestador|equivoca|mauvais numéro|erreur de numéro|trompé de numéro|messagerie|répondeur|falsche.{0,3} nummer|verwählt|anrufbeantworter|caixa postal|correio de voz|enganou/i.test(
        t,
      ),
    )
  )
    return;
  const facts = new Map();
  for (const s of turns) {
    // Require every clause to stand alone. Never infer a preference from
    // partial, negative, quoted, conditional or third-party statements.
    const parts = s.split(/[.!]\s+/u);
    const parsed = parts.map((v) => fact(v, l));
    if (parsed.every(Boolean)) for (const f of parsed) facts.set(f.text, f);
  }
  return [...facts.values()].slice(0, 5);
}
function translate(item, l) {
  const f = fact(item.text, l);
  if (f?.category === item.category) return f.text;
  const m = item.text.match(
    /^(Interest|Interés|Intérêt|Interesse|Avoid|Evitar|Éviter|Vermeiden): (.+)$/u,
  );
  if (m && topic(m[2])) {
    const g = fact(
      (/^(Avoid|Evitar|Éviter|Vermeiden)$/.test(m[1])
        ? "I prefer to avoid "
        : "I like ") + m[2],
      l,
    );
    if (g?.category === item.category) return g.text;
  }
  if (item.category === "personal_identity") {
    const n = item.text.match(
      /^(?:Call me|Llámame|Appelez-moi|Nenne mich|Chame-me) (\p{L}+)$/u,
    )?.[1];
    if (n && name(n))
      return (
        loc("Call me|Llámame|Appelez-moi|Nenne mich|Chame-me", l) + " " + n
      );
  }
}
export function variables(form, l, memory = {}) {
  const label = (k) => (Object.hasOwn(words, k) ? loc(words[k], l) : "");
  const avoid = new Set(form?.avoid_topics || []);
  const safe = (memory.facts || [])
    .map((item) => ({ item, text: translate(item, l) }))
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
    if (!text || item.category === "boundaries_and_avoidances") return false;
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
    preferred_name: form?.preferred_name || "none",
    topics: form?.topics.filter(allowed).map(label).join(", ") || "none",
    other_topic:
      (allowed(form?.other_topic) && label(form?.other_topic)) || "none",
    style: form?.style || "none",
    avoid_topics: [...avoid].map(label).join(", ") || "none",
    profile_summary: facts.join("; ").slice(0, 300) || "none",
    last_call: note
      ? (
          loc(
            "Last time|La última vez|La dernière fois|Letztes Mal|Da última vez",
            l,
          ) +
          ": " +
          note
        ).slice(0, 200)
      : "none",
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
