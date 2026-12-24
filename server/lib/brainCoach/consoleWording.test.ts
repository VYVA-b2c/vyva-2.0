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
