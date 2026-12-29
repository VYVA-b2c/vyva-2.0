// Clearer, formal wording for spoken exercises served to the console. It is
// applied only when a step is delivered. The stored prompt, answer key, score,
// level and catalogue fingerprint stay the same, and so does every answer.
// Text that does not match a known template exactly is left as it is.
//
// The call relay confirms that a question was read out by comparing words, and
// counts the digits in the last sentence of a reverse-digits prompt. So do not
// use quotation marks here, and keep a full stop before a list.
type Rule = [activity: string, pattern: RegExp, replacement: string | ((...parts: string[]) => string)];

const ordinals: Record<string, string[]> = {
  en: "first second third fourth fifth sixth seventh".split(" "),
  es: "primera segunda tercera cuarta quinta sexta séptima".split(" "),
  de: "erste zweite dritte vierte fünfte sechste siebte".split(" "),
  fr: "premier deuxième troisième quatrième cinquième sixième septième".split(" "),
  pt: "primeira segunda terceira quarta quinta sexta sétima".split(" "),
};
// "cat, grape, jacket. Which word is in position 3?"
const position = (language: string, lead: string, question: string, ask: (ordinal: string) => string): Rule =>
  ["word_order", new RegExp("^([^.?!]+)\\. " + question + " ([1-7])\\?$", "u"),
    (_all, words, n) => lead + words + ". " + ask(ordinals[language]![Number(n) - 1]!)];
const capital = (text: string) => text[0]!.toUpperCase() + text.slice(1);

const rules: Record<string, Rule[]> = {
  en: [
    position("en", "Here are the words. ", "Which word is in position", o => `What was the ${o} word?`),
    ["instruction_follow", /^([^.?!]+)\. Say only the word (before|after) ([^.?!]+)\.$/u, "Here are the words. $1. Say only the word just $2 $3."],
    ["target_count", /^Count how often you hear (?!the word )([^.?!]+)\. /u, "Count how often you hear the word $1. Here is the list. "],
    ["odd_one_out", /^Which does not belong\? /u, "Which word does not belong? "],
  ],
  es: [
    position("es", "Estas son las palabras. ", "¿Qué palabra ocupa la posición", o => `¿Cuál era la ${o} palabra?`),
    ["instruction_follow", /^([^.?!]+)\. Di solo la palabra (antes|después) de ([^.?!]+)\.$/u, "Estas son las palabras. $1. Diga solo la palabra que va justo $2 de $3."],
    ["target_count", /^Cuenta cuántas veces oyes (?!la palabra )([^.?!]+)\. /u, "Cuente cuántas veces oye la palabra $1. Esta es la lista. "],
    ["odd_one_out", /^¿Qué palabra no encaja\? /u, "¿Qué palabra no encaja con las demás? "],
    ["reverse_digits", /^Repite estas cifras al revés\. /u, "Repita estas cifras al revés. "],
    ["opposites", /^Piensa en el peso\. /u, "Piense en el peso. "],
    ["remaining_items", / y después otras 1\./u, " y después 1 más."],
    ["immediate_story_recall", /^(\p{Lu}\p{Ll}+) hace bocetos de /u, "$1 dibuja "],
    ["immediate_story_recall", /^¿De qué hace bocetos (\p{Lu}\p{Ll}+)\?$/u, "¿Qué dibuja $1?"],
    ["remaining_items", /^(Hay \d+ [^.?!]+)\. Vendes (\d+)/u, (_all, start, n) => `${start}. ${n === "1" ? "Se vende" : "Se venden"} ${n}`],
    ["curious_minds", /^Imagina (una exposición [^.?!]+)\. Propón /u, "Imagine $1. Proponga "],
  ],
  de: [
    position("de", "Hier sind die Wörter. ", "Welches Wort steht an Position", o => `Wie lautete das ${o} Wort?`),
    ["instruction_follow", /^([^.?!]+)\. Nenne nur das Wort (vor|nach) ([^.?!]+)\.$/u, "Hier sind die Wörter. $1. Nennen Sie nur das Wort direkt $2 $3."],
    ["target_count", /^Wie oft hörst du das Wort ([^.?!]+)\. /u, "Zählen Sie, wie oft Sie das Wort $1 hören. Hier ist die Liste. "],
    ["odd_one_out", /^Welches Wort passt nicht\? /u, "Welches Wort passt nicht zu den anderen? "],
    ["reverse_digits", /^Nenne diese Ziffern rückwärts\. /u, "Bitte nennen Sie diese Ziffern rückwärts. "],
    ["remaining_items", /^(Es gibt \d+ [^.?!]+)\. Du verkaufst (\d+)/u, "$1. Sie verkaufen $2"],
    ["curious_minds", /^Stell dir ([^.?!]+ vor)\. Nenne /u, "Stellen Sie sich $1. Nennen Sie "],
    ["spoken_riddles", /^In einer Reihe gilt: /u, "Mehrere Personen stehen in einer Schlange. "],
    // "Clara zeichnet im Park Vögel am Montag." reads better with the day first.
    ["immediate_story_recall", /^(\p{Lu}\p{Ll}+) (\p{Ll}+) ([^.?!]+) am ((?:Mon|Diens|Donners|Frei|Sams|Sonn)tag|Mittwoch)\./u, "Am $4 $2 $1 $3."],
  ],
  fr: [
    position("fr", "Voici les mots. ", "Quel mot se trouve à la position", o => `Quel était le ${o} mot ?`),
    ["instruction_follow", /^([^.?!]+)\. Dites seulement le mot (avant|après) ([^.?!]+)\.$/u, "Voici les mots. $1. Dites seulement le mot qui vient juste $2 $3."],
    ["target_count", /^Combien de fois entendez-vous le mot ([^.?!]+)\. /u, "Comptez combien de fois vous entendez le mot $1. Voici la liste. "],
    ["odd_one_out", /^Quel mot est intrus \? /u, "Quel est l’intrus ? "],
    // "du mot" avoids "de ouvert" and "de étroit".
    ["opposites", /Quel est le contraire de ([^.?!]+?) ?\? /u, "Quel est le contraire du mot $1 ? "],
    // "doux" also means soft, gentle and quiet. The stored answer is about taste.
    ["opposites", /^Quel est le contraire du mot doux \? /u, "Pensez au goût. Quel est le contraire du mot doux ? "],
    // "croque" is heard as "bites".
    ["immediate_story_recall", /^(\p{Lu}\p{Ll}+) croque des /u, "$1 dessine des "],
    ["immediate_story_recall", /^Que croque (\p{Lu}\p{Ll}+) ?\?$/u, "Que dessine $1 ?"],
    ["immediate_story_recall", / choisit une image sur les (\p{Ll}+) pour /u,
      (_all, subject) => ` choisit une image ${/^[aeiouéè]/u.test(subject!) ? "d’" : "de "}${subject} pour `],
    // "le lundi" means every Monday.
    ["immediate_story_recall", /^([^.?!]+) le (lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\./u, (_all, scene, day) => `${capital(day!)}, ${scene}.`],
  ],
  pt: [
    position("pt", "Aqui estão as palavras. ", "Que palavra está na posição", o => `Qual era a ${o} palavra?`),
    ["instruction_follow", /^([^.?!]+)\. Diga apenas a palavra (antes de|após) ([^.?!]+)\.$/u,
      (_all, words, side, word) => `Aqui estão as palavras. ${words}. Diga apenas a palavra que vem logo ${side === "após" ? "a seguir a" : side} ${word}.`],
    ["target_count", /^(Conte quantas vezes ouve a palavra [^.?!]+)\. (?!Aqui está )/u, "$1. Aqui está a lista. "],
    ["immediate_story_recall", /^(\p{Lu}\p{Ll}+) faz esboços de /u, "$1 desenha "],
    ["immediate_story_recall", /^De que faz esboços (\p{Lu}\p{Ll}+)\?$/u, "O que desenha $1?"],
    ["remaining_items", /^(Há \d+ [^.?!]+)\. Vende (\d+)/u, (_all, start, n) => `${start}. ${n === "1" ? "É vendido" : "São vendidos"} ${n}`],
    ["remaining_items", /Quantos ficam\?$/u, "Quantos sobram?"],
  ],
};

// Older handwritten items address the person informally. Each verb is changed
// only where it gives an instruction, never inside quotation marks or a list.
const start = "(?<=^|[.!?:] )";
const formal = (activities: string, pairs: [pattern: string, replacement: string][]): Rule[] =>
  activities.split(" ").flatMap(activity => pairs.map(([pattern, replacement]): Rule =>
    [activity, new RegExp(pattern + "(?!\\p{L})", "gu"), replacement]));

const older: Record<string, Rule[]> = {
  es: [
    ...formal("reverse_digits", [["^Dime(?= est[ao]s (?:cifras|números) en orden inverso\\.)", "Dígame"]]),
    ...formal("word_order", [["^Recuerda(?= esta lista de palabras:)", "Recuerde"]]),
    ...formal("odd_one_out", [["^Elige(?= el elemento que no pertenece al grupo:)", "Elija"]]),
    ...formal("target_count", [["^Escucha y cuenta(?= cuántas veces aparece la palabra )", "Escuche y cuente"]]),
    ...formal("number_sequence", [["^Continúa(?= este patrón numérico:)", "Continúe"]]),
    ...formal("opposites", [["^Di(?= lo contrario de la palabra )", "Diga"]]),
    ...formal("instruction_follow", [
      [start + "Vas a oír", "Va a oír"], [start + "Escucha", "Escuche"], [start + "Repite", "Repita"],
      [start + "Da(?= dos respuestas)", "Dé"], [start + "Di", "Diga"],
      ["(?<=, |: primero | y después )di", "diga"], ["(?<=en que los )has(?= oído)", "ha"],
      [start + "Sigue", "Siga"], [start + "No digas", "No diga"],
      ["(?<=(?:Primera|Segunda|Tercera): )di", "diga"], ["(?<=(?:Primera|Segunda|Tercera): )repite", "repita"],
      ["(?<=(?:Primera|Segunda|Tercera): )cuenta", "cuente"],
    ]),
    ...formal("curious_minds", [
      [start + "Cambia", "Cambie"], [start + "Combina", "Combine"], [start + "Imagina", "Imagine"],
      [start + "Piensa", "Piense"], [start + "Propón", "Proponga"], [start + "Rediseña", "Rediseñe"],
      [start + "Relaciona", "Relacione"], ["(?<= y )menciona", "mencione"], ["(?<= y )explica", "explique"],
      [start + "Sitúa", "Sitúe"], [start + "Di", "Diga"], ["(?<=^|[.!?] )¿Qué podrías", "¿Qué podría"],
    ]),
  ],
  de: [
    ...formal("word_order", [["^Merke dir(?= diese Wortliste:)", "Merken Sie sich"]]),
    ...formal("odd_one_out", [["^Wähle(?= den Begriff, der nicht zu den anderen passt:)", "Wählen Sie"]]),
    ...formal("number_sequence", [["^Setze(?= dieses Zahlenmuster fort:)", "Setzen Sie"]]),
    ...formal("opposites", [["^Nenne(?= das Gegenteil des Wortes )", "Nennen Sie"]]),
    ...formal("instruction_follow", [
      [start + "Du hörst", "Sie hören"], [start + "Höre", "Hören Sie"], [start + "Gib", "Geben Sie"],
      [start + "Nenne", "Nennen Sie"], [start + "Sage", "Sagen Sie"], [start + "Wiederhole", "Wiederholen Sie"],
      ["(?<=: )zuerst sage", "sagen Sie zuerst"], ["(?<=, |: zuerst |, dann )sage", "sagen Sie"], ["(?<=, |: zuerst |, dann )nenne", "nennen Sie"],
      [start + "Führe", "Führen Sie"], [start + "Andernfalls sage", "Andernfalls sagen Sie"],
      ["(?<=(?:Erstens|Zweitens|Drittens): )sage", "sagen Sie"], ["(?<=(?:Erstens|Zweitens|Drittens): )nenne", "nennen Sie"],
      ["(?<=(?:Erstens|Zweitens|Drittens): )wiederhole", "wiederholen Sie"], ["(?<=(?:Erstens|Zweitens|Drittens): )zähle", "zählen Sie"],
    ]),
    ...formal("curious_minds", [
      [start + "Denke dir", "Denken Sie sich"], [start + "Denke", "Denken Sie"], [start + "Stell dir", "Stellen Sie sich"],
      [start + "Ändere", "Ändern Sie"], [start + "Gestalte", "Gestalten Sie"], [start + "Schlage", "Schlagen Sie"],
      [start + "Verbinde", "Verbinden Sie"], ["(?<= und )nenne", "nennen Sie"], ["(?<= und )erkläre", "erklären Sie"],
      [start + "Beziehe deine Antwort", "Beziehen Sie Ihre Antwort"], [start + "Nenne", "Nennen Sie"],
    ]),
  ],
  fr: [
    ...formal("spoken_riddles", [[start + "Tourne-moi", "Tournez-moi"], [start + "Pose-moi", "Posez-moi"]]),
    ...formal("number_sequence", [["^Continue(?= cette suite de nombres)", "Continuez"]]),
    ...formal("opposites", [["^Donne(?= le contraire du mot )", "Donnez"]]),
    ...formal("odd_one_out", [["^Choisis(?= l’élément qui ne va pas avec les autres)", "Choisissez"]]),
    ...formal("word_order", [["^Mémorise(?= cette liste de mots)", "Mémorisez"]]),
    ...formal("instruction_follow", [
      [start + "Tu vas entendre", "Vous allez entendre"], [start + "Suis", "Suivez"], [start + "Écoute", "Écoutez"],
      [start + "Répète", "Répétez"], [start + "Donne", "Donnez"], [start + "Dis", "Dites"], [start + "Ne dis pas", "Ne dites pas"],
      ["(?<=, |, puis |consigne\\s: )dis", "dites"], ["(?<=consigne\\s: )répète", "répétez"], ["(?<=consigne\\s: )compte", "comptez"],
    ]),
    ...formal("curious_minds", [
      [start + "Dans ta réponse, pense", "Dans votre réponse, pensez"], [start + "Que pourrais-tu", "Que pourriez-vous"],
      [start + "Pense", "Pensez"], [start + "Trouve", "Trouvez"], [start + "Imagine", "Imaginez"], [start + "Propose", "Proposez"],
      [start + "Combine", "Combinez"], [start + "Change", "Changez"], [start + "Relie", "Reliez"], [start + "Transforme", "Transformez"],
      ["(?<=, puis )indique", "indiquez"], ["(?<= et )explique", "expliquez"],
    ]),
  ],
  pt: [
    ...formal("spoken_riddles", [
      ["^Abre-me(?= e )", "Abra-me"], ["(?<=; )fecha-me(?= e )", "feche-me"], [start + "Pendura-me(?= para )", "Pendure-me"],
      [start + "Puxa-me(?= pelo )", "Puxe-me"], ["(?<=Quando fico chei[oa], )leva-me", "leve-me"],
      [start + "Passa(?= .+ por mim e )", "Passe"], ["(?<=, )abre-me ou parte-me", "abra-me ou parta-me"],
      ["^Olha(?= por mim )", "Olhe"], ["(?<=^Olhe por mim .+ e )vê", "veja"],
    ]),
    ...formal("number_sequence", [["^Continua(?= esta sequência de números:)", "Continue"]]),
    ...formal("opposites", [["^Diz(?= o contrário da palavra )", "Diga"]]),
    ...formal("odd_one_out", [["^Escolhe(?= o elemento que não pertence ao grupo:)", "Escolha"]]),
    ...formal("word_order", [["^Memoriza(?= esta lista de palavras:)", "Memorize"]]),
    ...formal("instruction_follow", [
      [start + "Vais ouvir", "Vai ouvir"], [start + "Segue", "Siga"], [start + "Ouve", "Ouça"], [start + "Repete", "Repita"],
      [start + "Dá(?= duas respostas)", "Dê"], [start + "Diz", "Diga"], [start + "Não digas", "Não diga"],
      ["(?<=, |(?:Primeira|Segunda|Terceira): )diz", "diga"], ["(?<=(?:Primeira|Segunda|Terceira): )repete", "repita"],
      ["(?<=(?:Primeira|Segunda|Terceira): )conta", "conte"], ["(?<=em que os )ouviste", "ouviu"],
    ]),
    ...formal("curious_minds", [
      [start + "Na tua resposta, pensa", "Na sua resposta, pense"], [start + "O que poderias", "O que poderia"],
      [start + "Pensa", "Pense"], [start + "Indica", "Indique"], [start + "Imagina", "Imagine"], [start + "Propõe", "Proponha"],
      [start + "Combina", "Combine"], [start + "Altera", "Altere"], [start + "Relaciona", "Relacione"], [start + "Redesenha", "Redesenhe"],
      ["(?<= e )indica", "indique"], ["(?<= e )explica", "explique"],
    ]),
  ],
};

// Wrong choices that could also be right, by the word asked about. They are
// not read out. The scorer still knows them, so no result changes.
const alsoRight: Record<string, Record<string, string[]>> = {
  en: { dark: ["light"], easy: ["hard"], loud: ["soft"], rough: ["soft"] },
  es: {},
  de: { hoch: ["tief"], tief: ["hoch"], einfach: ["schwer"], schwierig: ["leicht"] },
  fr: { facile: ["dur"], dur: ["facile", "doux"], doux: ["dur", "fort", "rugueux"], fort: ["doux", "bas"], rugueux: ["doux"], bas: ["fort"] },
  pt: {},
};
const asked: Record<string, RegExp> = {
  en: /^(.*Which word means the opposite of ([^.?!]+)\? )([^?]+)\?$/u,
  de: /^(.*Welches Wort ist das Gegenteil von ([^.?!]+)\? )([^?]+)\?$/u,
  fr: /^(.*Quel est le contraire du mot ([^.?!]+) \? )([^?]+)\?$/u,
};
function withoutSecondAnswer(prompt: string, language: string) {
  const match = asked[language]?.exec(prompt);
  if (!match) return prompt;
  const drop = alsoRight[language]![match[2]!];
  if (!drop) return prompt;
  const options = match[3]!.split(", "), kept = options.filter(option => !drop.includes(option));
  // Always leave a real choice of at least two words.
  return kept.length < 2 || kept.length === options.length ? prompt : match[1] + kept.join(", ") + "?";
}

export function consoleWording(activity: string, prompt: string, locale: string) {
  const language = locale.split("-")[0]!;
  let text = prompt;
  for (const [key, pattern, replacement] of [...(rules[language] ?? []), ...(older[language] ?? [])]) {
    if (key !== activity) continue;
    if (pattern.global && typeof replacement === "string") {
      // The older rules can also match after a colon or a conjunction.
      const quotes = [...text.matchAll(/«[^»]*»|„[^“]*“|“[^”]*”|"[^"]*"/gu)];
      text = text.replace(pattern, (match: string, offset: number) =>
        quotes.some(quote => offset >= quote.index && offset < quote.index + quote[0].length)
          ? match : replacement);
    } else {
      text = text.replace(pattern, replacement as string);
    }
  }
  return activity === "opposites" ? withoutSecondAnswer(text, language) : text;
}
