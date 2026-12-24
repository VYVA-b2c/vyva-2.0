import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { days, digits, generate, lex, locales, names, opposites, places, subjects, voiceKeys } from "./replenish.mjs";
import { relatedOpposites, soundAlike, spokenExercises, spokenItems, spokenSeconds, voiceMinutes } from "./spokenCalls.mjs";

type Item = ReturnType<typeof spokenItems>[number];

const levels = [1, 2, 3, 4, 5];
const ordinalWords = [
  "first second third fourth fifth sixth seventh",
  "primera segunda tercera cuarta quinta sexta séptima",
  "erste zweite dritte vierte fünfte sechste siebte",
  "premier deuxième troisième quatrième cinquième sixième septième",
  "primeira segunda terceira quarta quinta sexta sétima",
].map((words) => words.split(" "));
const quotedWord = (text: string) => text.match(/[“«„]\s*(.*?)\s*[”»“]/u)?.[1];
const numberTokens = (text: string) => (text.match(/\d+/g) ?? []).map(Number);
const sections = (text: string) => text.split(/[.?]\s+/);
const wordList = (text: string) => text.split(":").at(-1)!.replace(/\.$/, "").trim().split(", ");

function checkAnswer(game: string, level: number, language: number, { prompt, key }: Item) {
  const parts = sections(prompt);
  switch (game) {
    case "immediate_story_recall": {
      if (language === 3) expect(prompt).not.toContain("image sur les");
      const firstSentence = parts[0].toLowerCase();
      const lastSentence = parts.at(-1)!;
      const topic = subjects[language].find((v: string) => firstSentence.includes(v.toLowerCase()));
      const place = places[language].filter((v: string) => firstSentence.includes(v.toLowerCase())).sort((a: string, b: string) => b.length - a.length)[0];
      const day = days[language].find((v: string) => firstSentence.includes(v.toLowerCase()));
      const postcardAuthor = parts[1]?.split(" ")[0];
      const collector = lastSentence.split(" ")[0];
      const expected = [[topic], [topic, place], [topic, day], [topic, postcardAuthor], [place, day, collector]][level - 1];
      expect(key.details?.map((detail) => detail.variants[0])).toEqual(expected);
      expect(key.details?.every((detail) => detail.question.endsWith("?"))).toBe(true);
      break;
    }
    case "reverse_digits": {
      const sequence = wordList(prompt).map((word) => digits[language].indexOf(word));
      expect(sequence).toHaveLength(level + 2);
      expect(sequence.every((digit) => digit >= 0)).toBe(true);
      expect(new Set(sequence.slice(1).map((digit, i) => digit - sequence[i])).size).toBeGreaterThan(1);
      expect(key.sequence).toEqual(sequence.reverse().map(String));
      break;
    }
    case "word_order": {
      const i = ordinalWords[language].findIndex((word) => parts[1].includes(" " + word + " "));
      expect(key.primary).toBe(wordList(parts[0])[i]);
      break;
    }
    case "instruction_follow": {
      const words = wordList(parts[0]);
      const reference = words.indexOf(quotedWord(parts[1])!);
      const before = ["before", "antes de", "vor", "avant", "antes de"][language];
      expect(reference).toBeGreaterThanOrEqual(0);
      expect(key.primary).toBe(words[reference + (parts[1].includes(" " + before + " ") ? -1 : 1)]);
      break;
    }
    case "target_count": {
      const target = quotedWord(parts[0]);
      const words = wordList(parts[1]);
      expect(words[0]).not.toBe(target);
      expect(key.count).toBe(words.filter((word) => word === target).length);
      break;
    }
    case "odd_one_out": {
      const words = wordList(parts[1]);
      const group = lex[language].find((group: string[]) => words.filter((word) => group.includes(word)).length === words.length - 1);
      expect(group).toBeDefined();
      expect(words.filter((word) => !group?.includes(word))).toEqual([key.primary]);
      break;
    }
    case "opposites": {
      const pool = opposites[language];
      const asked = quotedWord(prompt);
      const excluded = [
        [], ["dulce", "ácido"], [], ["doux", "acide"], ["doce", "ácido"],
      ][language];
      expect(excluded).not.toContain(asked);
      const target = pool.indexOf(asked);
      const pair = Math.floor(target / 2);
      const choices = prompt.split(":").at(-1)!.trim().replace(/\s*\?$/, "").split(/, | (?:or|o|u|oder|ou) /);
      expect(key.primary).toBe(pool[target ^ 1]);
      expect(choices.filter((choice) => choice === key.primary)).toHaveLength(1);
      expect(choices.filter((choice) => choice !== key.primary)).toEqual(expect.arrayContaining(key.reject ?? []));
      for (const choice of choices.filter((choice) => choice !== key.primary)) {
        const index = pool.indexOf(choice);
        expect(index).toBeGreaterThanOrEqual(0);
        const distractor = Math.floor(index / 2);
        expect(distractor).not.toBe(pair);
        expect(relatedOpposites.some((group) => group.includes(pair) && group.includes(distractor))).toBe(false);
      }
      break;
    }
    case "number_sequence": {
      const sequence = numberTokens(prompt);
      const steps = sequence.slice(1).map((value, i) => value - sequence[i]);
      const changes = steps.slice(1).map((step, i) => step - steps[i]);
      expect(sequence.length).toBeLessThanOrEqual(6);
      expect(new Set(changes).size).toBe(1);
      expect(key.number).toBe(sequence.at(-1)! + steps.at(-1)! + changes[0]);
      expect([...sequence, key.number!].every((value) => value >= 0 && value <= 100)).toBe(true);
      break;
    }
    case "remaining_items": {
      const [start, sold, more = 0] = numberTokens(prompt);
      expect(start - sold - more).toBe(key.number);
      expect(key.number).toBeGreaterThanOrEqual(2);
      break;
    }
    case "spoken_riddles": {
      const clues = parts.slice(1, -1).map((line) => line.split(" "));
      const orderedPairs = new Map(clues.map((words) => [words[0], words.at(-1)]));
      const between = parts.at(-1)!.match(/\p{Lu}\p{L}+/gu)?.filter((word) => names.includes(word)) ?? [];
      expect(clues.length).toBeLessThanOrEqual(4);
      expect(between).toHaveLength(2);
      const answer = orderedPairs.get(between[0]);
      expect(answer).toBe(key.primary);
      expect(orderedPairs.get(answer!)).toBe(between[1]);
      break;
    }
    case "curious_minds":
      expect(numberTokens(prompt)).toEqual([level + 1]);
      expect(key).toEqual({ participation: true });
      break;
    default:
      throw new Error("Missing answer check for " + game);
  }

  const listSection = {
    word_order: parts[0],
    instruction_follow: parts[0],
    target_count: parts[1],
    odd_one_out: parts[1],
  }[game];
  if (listSection) {
    const words = wordList(listSection);
    for (const [a, b] of soundAlike[language]) {
      expect(words.includes(a) && words.includes(b)).toBe(false);
    }
  }
}

describe("scheduled phone exercises", () => {
  it("uses the same eleven durations as the booking wizard", () => {
    const source = readFileSync(new URL("../../../sites/vyva-demo/brain.js", import.meta.url), "utf8");
    const wizardMinutes = Object.fromEntries([...source.matchAll(/\["([a-z_]+)","[^"]+","voix",(\d+)\]/g)].map(([, game, minutes]) => [game, Number(minutes)]));
    expect(voiceKeys).toHaveLength(11);
    expect(Object.keys(voiceMinutes).sort()).toEqual([...voiceKeys].sort());
    expect(voiceMinutes).toEqual(wizardMinutes);
  });

  it.each(locales.flatMap((locale) => levels.map((level) => [locale, level] as const)))(
    "fills game time with correct, repeatable items in %s at level %i",
    (locale, level) => {
      for (const game of voiceKeys as (keyof typeof voiceMinutes)[]) {
        for (let seed = 0; seed < 16; seed++) {
          const session = "call-test-" + seed;
          const items = spokenItems(game, level, locale, session);
          expect(items.length).toBeGreaterThan(0);
          expect(new Set(items.map((item) => item.identity)).size).toBe(items.length);
          const seconds = items.reduce((total, item) => total + spokenSeconds(item), 0);
          expect(Math.abs(seconds - voiceMinutes[game] * 60)).toBeLessThanOrEqual(45);
          expect(spokenItems(game, level, locale, session)).toEqual(items);
          for (const item of items) checkAnswer(game, level, locales.indexOf(locale), item);
        }
      }
    },
  );

  it("preserves the voice_exercises payload and selected game order", () => {
    const session = "call-payload";
    const games = ["reverse_digits", "immediate_story_recall", "curious_minds"];
    const items = JSON.parse(spokenExercises({ games, language: "en", voiceLevel: 3 }, session));
    const [digits, stories, openEnded] = games.map((game) => spokenItems(game, 3, "en-GB", session));
    expect(items).toEqual([
      ...digits.map(({ prompt, key }) => ({ say: prompt, answer: key.sequence!.join(" ") })),
      ...stories.map(({ prompt, key }) => ({ say: prompt, ask: key.details!.map(({ question, variants }) => ({ question, answer: variants[0] })) })),
      ...openEnded.map(({ prompt }) => ({ say: prompt, answer: "participation" })),
    ]);
  });

  it("keeps the existing exercise generator output for fixed seeds", () => {
    const items = voiceKeys.flatMap((game) => locales.flatMap((locale) => levels.flatMap((level) =>
      ["fixture", 42].map((seed) => generate(game, level, locale, seed)),
    )));
    expect(createHash("sha256").update(JSON.stringify(items)).digest("hex")).toBe(
      "1072093e49243d2463ba192dfcf607589fb6fef5c741f484d99d4b80a0d9076f",
    );
  });
});
