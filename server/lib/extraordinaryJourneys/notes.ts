import notes from "./notes.json" with { type: "json" };
import { reviewedJourneys } from "./catalogue.js";

export type JourneyPassage = { title: string; text: string };

// Small words that appear throughout the notes and say nothing about the subject.
const common = new Set(["the", "and", "about", "from", "with", "for", "today", "journey", "history", "ancient", "mystery", "object", "life"]);
const words = (value: string) => value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const nameKey = (value: string) => words(value).join(" ");

// A meeting needs the exact name of a person this release has switched on.
export function enabledPerson(query: string) {
  const name = nameKey(query);
  if (!name) return undefined;
  for (const journey of reviewedJourneys()) {
    if (journey.adventure !== "people") continue;
    const note = notes.people.find(({ key }) => key === journey.key);
    const names = [journey.title, ...Object.values(journey.labels ?? {}), ...(note?.aliases ?? [])];
    if (note && names.some((entry) => nameKey(entry) === name)) {
      return { name: journey.title, passages: note.passages as JourneyPassage[] };
    }
  }
  return undefined;
}

// Keep passages with every keyword, or with half of them when one is in the title. Title matches come first.
export function findPassages(query: string): JourneyPassage[] {
  if (!reviewedJourneys().some(({ adventure }) => adventure !== "people")) return [];
  const keywords = [...new Set(words(query))].filter((word) => word.length > 2 && !common.has(word));
  if (!keywords.length) return [];
  return notes.passages
    .map((passage) => {
      const title = new Set(words(passage.title));
      const all = new Set([...title, ...words(passage.text)]);
      const found = keywords.filter((word) => all.has(word)).length;
      const inTitle = keywords.filter((word) => title.has(word)).length;
      const keep = found === keywords.length || (inTitle > 0 && found * 2 >= keywords.length);
      return { passage, score: keep ? inTitle * 2 + found : 0 };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map(({ passage }) => passage);
}
