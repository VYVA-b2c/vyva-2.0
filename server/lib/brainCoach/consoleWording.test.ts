import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { consoleWording } from "./consoleWording.js";
import { build, locales, voiceKeys } from "./replenish.mjs";

const normal = (text: string) => text.normalize("NFKC").toLowerCase();
const sentences = (text: string) => text.split(/[.!?]/u).map((part) => part.trim()).filter(Boolean);
const numbers = (text: string) => text.match(/\d+/g) ?? [];
const list = (text: string) => {
  const part = sentences(text).find((sentence) => sentence.split(", ").length > 2);
  return part?.split(", ").map(normal) ?? [];
};
const ordinals = [
  "first second third fourth fifth sixth seventh",
  "primera segunda tercera cuarta quinta sexta séptima",
  "erste zweite dritte vierte fünfte sechste siebte",
  "premier deuxième troisième quatrième cinquième sixième septième",
  "primeira segunda terceira quarta quinta sexta sétima",
].map(words => words.split(" "));
const backwards = [
  /before (?<word>.+)$/u, /antes de (?<word>.+)$/u, /vor (?<word>.+)$/u,
  /avant (?<word>.+)$/u, /antes de (?<word>.+)$/u,
];
const forwards = [
  /after (?<word>.+)$/u, /después de (?<word>.+)$/u, /nach (?<word>.+)$/u,
  /après (?<word>.+)$/u, /a seguir a (?<word>.+)$/u,
];
const secondAnswers: Record<string, Record<string, string[]>> = {
  en: { dark:["light"], easy:["hard"], loud:["soft"], rough:["soft"] },
  de: { hoch:["tief"], tief:["hoch"], einfach:["schwer"], schwierig:["leicht"] },
  fr: { facile:["dur"], dur:["facile","doux"], doux:["dur","fort","rugueux"], fort:["doux","bas"], rugueux:["doux"], bas:["fort"] },
};
const testedLevels = [1, 2, 3, 4, 5];

describe("console wording", () => {
  it.each(locales)("preserves the answers of the reviewed %s templates at all levels", (locale) => {
    const index = locales.indexOf(locale);
    for (const activity of voiceKeys) {
      const rows = build(activity, locale, {}, 20, 0, testedLevels);
      expect(rows).toHaveLength(100);
      for (const { p: original, b: key } of rows) {
        const updated = consoleWording(activity, original, locale);
        if (activity === "word_order") {
          const order = list(updated);
          const ordinal = ordinals[index].findIndex((word) =>
            normal(sentences(updated).at(-1)!).split(" ").includes(word));
          expect(order).toEqual(list(original));
          expect(order[ordinal]).toBe(normal(key.primary));
        } else if (activity === "instruction_follow") {
          const order = list(updated);
          const question = sentences(updated).at(-1)!;
          const before = backwards[index].exec(question)?.groups?.word;
          const after = forwards[index].exec(question)?.groups?.word;
          expect(order).toEqual(list(original));
          expect(before || after).toBeTruthy();
          expect(order[order.indexOf(normal((before ?? after)!)) + (before ? -1 : 1)])
            .toBe(normal(key.primary));
        } else if (activity === "target_count") {
          const target = sentences(original)[0].split(" ").at(-1)!;
          expect(normal(sentences(updated)[0])).toContain(normal(target));
          expect(list(updated)).toEqual(list(original));
          expect(list(updated).filter(word => word === normal(target))).toHaveLength(key.count);
        } else if (activity === "reverse_digits") {
          const digits = sentences(updated).at(-1)!.split(", ");
          expect(digits).toEqual(sentences(original).at(-1)!.split(", "));
          expect(digits.map(word => key.spoken_tokens[word]).reverse()).toEqual(key.sequence);
        } else if (activity === "remaining_items") {
          expect(numbers(updated)).toEqual(numbers(original));
          const [start, ...subtractions] = numbers(updated).map(Number);
          expect(start - subtractions.reduce((sum, n) => sum + n, 0)).toBe(key.number);
        } else if (activity === "opposites") {
          const options = sentences(updated).at(-1)!.split(", ");
          const originalOptions = sentences(original).at(-1)!.split(", ");
          const target = sentences(original).at(-2)!.split(" ").at(-1)!;
          const allowed = secondAnswers[locale.slice(0, 2)]?.[target] ?? [];
          const filtered = originalOptions.filter(option => !allowed.includes(option));
          expect(options).toEqual(filtered.length >= 2 ? filtered : originalOptions);
          expect(options).toContain(key.primary);
        } else if (activity === "immediate_story_recall") {
          const forbidden = /\b(?:croque|hace bocetos|faz esboços)\b/u;
          expect(updated).not.toMatch(forbidden);
          if (locale === "fr-FR") expect(updated).not.toContain("image sur les");
          for (const detail of key.details) {
            expect(normal(updated)).toContain(normal(detail.variants[0]));
            expect(consoleWording(activity, detail.question, locale)).not.toMatch(forbidden);
          }
        } else if (activity === "odd_one_out") {
          const words = list(updated);
          expect(words).toEqual(list(original));
          expect(words.filter((word) => !key.reject.map(normal).includes(word))).toEqual([normal(key.primary)]);
        } else if (activity === "number_sequence") {
          const sequence = numbers(updated).map(Number);
          const steps = sequence.slice(1).map((value, i) => value - sequence[i]);
          const stepChange = steps[1] - steps[0];
          expect(numbers(updated)).toEqual(numbers(original));
          expect(sequence.at(-1)! + steps.at(-1)! + stepChange).toBe(key.number);
        } else if (activity === "spoken_riddles") {
          const parts = sentences(updated);
          if (locale === "de-DE") expect(parts.shift()).toBe("Mehrere Personen stehen in einer Schlange");
          else expect(updated).toBe(original);
          const [first, ...rest] = parts;
          const clues = [first.split(/, |: /u).at(-1)!, ...rest.slice(0, -1)];
          const following = new Map(clues.map((clue) => {
            const words = clue.split(" ");
            return [words[0], words.at(-1)];
          }));
          const [, left, right] = rest.at(-1)!.match(/(\p{Lu}\p{L}+) (?:and|y|und|et|e) (\p{Lu}\p{L}+)$/u)!;
          const answer = following.get(left);
          expect(answer).toBe(key.primary);
          expect(following.get(answer!)).toBe(right);
        } else if (activity === "curious_minds") {
          expect(numbers(updated)).toEqual(numbers(original));
          expect(key.participation).toBe(true);
        }
        if (locale === "es-ES") expect(updated).not.toMatch(/\b(repite|di solo|oyes|vendes|imagina|propón|piensa)\b/iu);
        if (locale === "de-DE") expect(updated).not.toMatch(/\b(du|dir|nenne|hörst|verkaufst|stell)\b/iu);
      }
    }
  });

  it("clarifies the French taste question without changing the answer", () => {
    expect(consoleWording("opposites", "Quel est le contraire de doux ? acide, rugueux, calme?", "fr-FR"))
      .toBe("Pensez au goût. Quel est le contraire du mot doux ? acide, calme?");
  });

  it("uses singular wording for one more item in Spanish", () => {
    const prompt = "Hay 10 entradas. Vendes 2 y después otras 1. ¿Cuántas quedan?";
    expect(consoleWording("remaining_items", prompt, "es-ES"))
      .toBe("Hay 10 entradas. Se venden 2 y después 1 más. ¿Cuántas quedan?");
  });

  it("elides de before the vowel in a French story subject", () => {
    const prompt = "Leo croque des livres. Mia choisit une image sur les arbres pour une carte postale.";
    expect(consoleWording("immediate_story_recall", prompt, "fr-FR"))
      .toBe("Leo dessine des livres. Mia choisit une image d’arbres pour une carte postale.");
  });

  it("only drops alternative choices and preserves at least two", () => {
    const question = "Which word means the opposite of dark? ";
    expect(consoleWording("opposites", question + "bright, light, cold?", "en-GB"))
      .toBe(question + "bright, cold?");
    expect(consoleWording("opposites", question + "bright, light?", "en-GB"))
      .toBe(question + "bright, light?");
    for (const locale of locales) for (const game of voiceKeys)
      expect(consoleWording(game, "A custom classroom exercise.", locale)).toBe("A custom classroom exercise.");
  });
});

describe("older handwritten console wording", () => {
  it.each([
  ["es-ES", "reverse_digits", "Dime estas cifras en orden inverso. 4, 7.", "Dígame estas cifras en orden inverso. 4, 7."],
  ["es-ES", "word_order", "Recuerda esta lista de palabras: tren, pera.", "Recuerde esta lista de palabras: tren, pera."],
  ["es-ES", "odd_one_out", "Elige el elemento que no pertenece al grupo: tren, pera, uva.", "Elija el elemento que no pertenece al grupo: tren, pera, uva."],
  ["es-ES", "target_count", "Escucha y cuenta cuántas veces aparece la palabra «tren» en esta lista: tren, pera.", "Escuche y cuente cuántas veces aparece la palabra «tren» en esta lista: tren, pera."],
  ["es-ES", "instruction_follow", "Si seis es mayor que uno, di tren.", "Si seis es mayor que uno, diga tren."],
  ["es-ES", "curious_minds", "Combina «tren» y «pera» para ayudar a alguien y menciona una desventaja.", "Combine «tren» y «pera» para ayudar a alguien y mencione una desventaja."],
  ["de-DE", "word_order", "Merke dir diese Wortliste: Zug, Birne.", "Merken Sie sich diese Wortliste: Zug, Birne."],
  ["de-DE", "odd_one_out", "Wähle den Begriff, der nicht zu den anderen passt: Zug, Birne, Traube.", "Wählen Sie den Begriff, der nicht zu den anderen passt: Zug, Birne, Traube."],
  ["de-DE", "instruction_follow", "Wenn sechs größer als eins ist, sage Zug.", "Wenn sechs größer als eins ist, sagen Sie Zug."],
  ["de-DE", "curious_minds", "Verbinde „Zug“ und „Birne“, um jemandem zu helfen, und nenne einen Nachteil.", "Verbinden Sie „Zug“ und „Birne“, um jemandem zu helfen, und nennen Sie einen Nachteil."],
  ["es-ES","number_sequence","Continúa este patrón numérico: 7, 14, 21. ¿Qué número sigue?","Continúe este patrón numérico: 7, 14, 21. ¿Qué número sigue?"],
  ["es-ES","opposites","Di lo contrario de la palabra ancho.","Diga lo contrario de la palabra ancho."],
  ["es-ES","instruction_follow","Vas a oír tres instrucciones. Sigue solo la segunda. Primera: di tren. Segunda: repite pera. Tercera: cuenta las palabras de «tren y repite».","Va a oír tres instrucciones. Siga solo la segunda. Primera: diga tren. Segunda: repita pera. Tercera: cuente las palabras de «tren y repite»."],
  ["es-ES","instruction_follow","Escucha tren y pera. Di primero la segunda palabra. No digas la primera.","Escuche tren y pera. Diga primero la segunda palabra. No diga la primera."],
  ["es-ES","curious_minds","Piensa en «tren». Di otro uso que podría tener. Sitúa la idea en un parque.","Piense en «tren». Diga otro uso que podría tener. Sitúe la idea en un parque."],
  ["es-ES","curious_minds","Piensa en «tren». ¿Qué podrías crear con ese objeto? Sitúa la idea en un parque.","Piense en «tren». ¿Qué podría crear con ese objeto? Sitúe la idea en un parque."],
  ["de-DE","number_sequence","Setze dieses Zahlenmuster fort: 7, 14, 21. Welche Zahl kommt als Nächstes?","Setzen Sie dieses Zahlenmuster fort: 7, 14, 21. Welche Zahl kommt als Nächstes?"],
  ["de-DE","opposites","Nenne das Gegenteil des Wortes breit.","Nennen Sie das Gegenteil des Wortes breit."],
  ["de-DE","instruction_follow","Du hörst drei Anweisungen. Führe nur die zweite aus. Erstens: sage Zug. Zweitens: wiederhole Birne. Drittens: zähle die Wörter in „Zug und sage“.","Sie hören drei Anweisungen. Führen Sie nur die zweite aus. Erstens: sagen Sie Zug. Zweitens: wiederholen Sie Birne. Drittens: zählen Sie die Wörter in „Zug und sage“."],
  ["de-DE","instruction_follow","Wenn sechs größer als eins ist, sage Zug. Andernfalls sage Birne.","Wenn sechs größer als eins ist, sagen Sie Zug. Andernfalls sagen Sie Birne."],
  ["de-DE","curious_minds","Denke an den Gegenstand „Zug“. Nenne eine andere Verwendung dafür. Beziehe deine Antwort auf eine Situation im Park.","Denken Sie an den Gegenstand „Zug“. Nennen Sie eine andere Verwendung dafür. Beziehen Sie Ihre Antwort auf eine Situation im Park."],
  ["fr-FR","number_sequence","Continue cette suite de nombres : 7, 14, 21. Quel nombre vient ensuite ?","Continuez cette suite de nombres : 7, 14, 21. Quel nombre vient ensuite ?"],
  ["fr-FR","opposites","Donne le contraire du mot « large ».","Donnez le contraire du mot « large »."],
  ["fr-FR","odd_one_out","Choisis l’élément qui ne va pas avec les autres : train, poire, raisin.","Choisissez l’élément qui ne va pas avec les autres : train, poire, raisin."],
  ["fr-FR","word_order","Mémorise cette liste de mots : train, poire. Quel mot est apparu en premier ?","Mémorisez cette liste de mots : train, poire. Quel mot est apparu en premier ?"],
  ["fr-FR","instruction_follow","Tu vas entendre trois consignes. Suis uniquement la deuxième. Première consigne : dis train. Deuxième consigne : répète poire. Troisième consigne : compte les mots dans « train, dis ».","Vous allez entendre trois consignes. Suivez uniquement la deuxième. Première consigne : dites train. Deuxième consigne : répétez poire. Troisième consigne : comptez les mots dans « train, dis »."],
  ["fr-FR","instruction_follow","Donne deux réponses dans cet ordre : d’abord, dis train, puis dis poire. Ne dis pas raisin.","Donnez deux réponses dans cet ordre : d’abord, dites train, puis dites poire. Ne dites pas raisin."],
  ["fr-FR","curious_minds","Pense à l’objet « train ». Que pourrais-tu fabriquer avec cet objet ? Dans ta réponse, pense à une situation dans un parc.","Pensez à l’objet « train ». Que pourriez-vous fabriquer avec cet objet ? Dans votre réponse, pensez à une situation dans un parc."],
  ["fr-FR","curious_minds","Combine « train » et « poire » pour aider quelqu’un, puis indique un inconvénient.","Combinez « train » et « poire » pour aider quelqu’un, puis indiquez un inconvénient."],
  ["pt-PT","number_sequence","Continua esta sequência de números: 7, 14, 21. Que número vem a seguir?","Continue esta sequência de números: 7, 14, 21. Que número vem a seguir?"],
  ["pt-PT","opposites","Diz o contrário da palavra «largo».","Diga o contrário da palavra «largo»."],
  ["pt-PT","odd_one_out","Escolhe o elemento que não pertence ao grupo: comboio, pera, uva.","Escolha o elemento que não pertence ao grupo: comboio, pera, uva."],
  ["pt-PT","word_order","Memoriza esta lista de palavras: comboio, pera. Que palavra apareceu em primeiro lugar?","Memorize esta lista de palavras: comboio, pera. Que palavra apareceu em primeiro lugar?"],
  ["pt-PT","instruction_follow","Vais ouvir três instruções. Segue apenas a segunda. Primeira: diz comboio. Segunda: repete pera. Terceira: conta as palavras em «comboio, diz».","Vai ouvir três instruções. Siga apenas a segunda. Primeira: diga comboio. Segunda: repita pera. Terceira: conte as palavras em «comboio, diz»."],
  ["pt-PT","instruction_follow","Desta lista, diz apenas os elementos que sejam frutas, pela ordem em que os ouviste: comboio, pera.","Desta lista, diga apenas os elementos que sejam frutas, pela ordem em que os ouviu: comboio, pera."],
  ["pt-PT","curious_minds","Pensa no objeto «comboio». O que poderias criar com este objeto? Na tua resposta, pensa numa situação num parque.","Pense no objeto «comboio». O que poderia criar com este objeto? Na sua resposta, pense numa situação num parque."],
  ["pt-PT","curious_minds","Combina «comboio» e «pera» para ajudar alguém e indica uma desvantagem.","Combine «comboio» e «pera» para ajudar alguém e indique uma desvantagem."],
  ["de-DE","instruction_follow","Gib zwei Antworten in dieser Reihenfolge: zuerst sage Zug, dann nenne Birne.","Geben Sie zwei Antworten in dieser Reihenfolge: sagen Sie zuerst Zug, dann nennen Sie Birne."],
  ["fr-FR","spoken_riddles","J’ai deux aiguilles. Tourne-moi vers la gauche. Qui suis-je ?","J’ai deux aiguilles. Tournez-moi vers la gauche. Qui suis-je ?"],
  ["fr-FR","spoken_riddles","J’ai quatre pieds. Pose-moi près du mur. Qui suis-je ?","J’ai quatre pieds. Posez-moi près du mur. Qui suis-je ?"],
  ["pt-PT","spoken_riddles","Abre-me e a luz entra; fecha-me e a luz desaparece. O que sou?","Abra-me e a luz entra; feche-me e a luz desaparece. O que sou?"],
  ["pt-PT","spoken_riddles","Tenho uma pega. Pendura-me para arrumar a sala. O que sou?","Tenho uma pega. Pendure-me para arrumar a sala. O que sou?"],
  ["pt-PT","spoken_riddles","Tenho rodas. Puxa-me pelo fio. O que sou?","Tenho rodas. Puxe-me pelo fio. O que sou?"],
  ["pt-PT","spoken_riddles","Guardo livros. Quando fico cheia, leva-me para casa. O que sou?","Guardo livros. Quando fico cheia, leve-me para casa. O que sou?"],
  ["pt-PT","spoken_riddles","Sou redondo. Passa a linha por mim e puxe. O que sou?","Sou redondo. Passe a linha por mim e puxe. O que sou?"],
  ["pt-PT","spoken_riddles","Sou uma casca. Para comer, abre-me ou parte-me. O que sou?","Sou uma casca. Para comer, abra-me ou parta-me. O que sou?"],
  ["pt-PT","spoken_riddles","Olha por mim durante a noite e vê a lua. O que sou?","Olhe por mim durante a noite e veja a lua. O que sou?"],
  ])("formalizes %s %s and preserves its exercise text", (locale, activity, before, after) => {
    const updated = consoleWording(activity, before, locale);
    expect(updated).toBe(after);
    expect(consoleWording(activity, updated, locale)).toBe(updated);
  });

  it("skips command-like words inside quoted exercise material", () => {
    const Spanish = "Combina «tren y menciona» y menciona una desventaja.";
    const German = "Verbinde „Zug und nenne“ und nenne einen Nachteil.";
    expect(consoleWording("curious_minds", Spanish, "es-ES"))
      .toBe("Combine «tren y menciona» y mencione una desventaja.");
    expect(consoleWording("curious_minds", German, "de-DE"))
      .toBe("Verbinden Sie „Zug und nenne“ und nennen Sie einen Nachteil.");
  });

  it("preserves wording for the full automatically generated bank matrix", () => {
    const results = locales.flatMap(locale => voiceKeys.map(activity =>
      build(activity, locale, {}, 110, 0, testedLevels).map(({ p, b }) => [
        consoleWording(activity, p, locale),
        ...(b.details ?? []).map((detail: { question: string }) =>
          consoleWording(activity, detail.question, locale)),
      ]),
    ));
    const digest = createHash("sha256").update(JSON.stringify(results)).digest("hex");
    expect(digest).toBe("ef3594cd4fc5d61c3aa11a1476f46da10fecb7189e51f9cb1004b22eb680c094");
  });
});
