// Canonical B2C hobby labels are stored in English, independently of display language.
const hobbyGroups = {
  famille: ["Family"], jardinage: ["Gardening"], voyages: ["Travel"],
  musique: ["Music", "Singing / Choir"], lecture: ["Reading", "Book club"],
  cuisine: ["Cooking / Baking"],
  sport: ["Sport", "Football", "Tennis", "Cycling", "Swimming", "Golf", "Bowls"],
  animaux: ["Pets", "Animals"], actualites: ["News"], cinema: ["Cinema / TV"],
  souvenirs: ["Memories"],
  creation: ["Painting / Drawing", "Knitting / Sewing", "Photography", "Pottery", "Writing"],
};

export const topicCodes = Object.keys(hobbyGroups);
export function validTopics(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= topicCodes.length &&
    value.every(code => topicCodes.includes(code)) && new Set(value).size === value.length;
}

export type Section = {
  hobbies?: string[];
  companion?: { include: string[]; exclude: string[] };
};

export function readInterests(section: Section) {
  const hobbies = new Set(section.hobbies ?? []);
  const inherited = Object.entries(hobbyGroups)
    .filter(([, labels]) => labels.some(label => hobbies.has(label)))
    .map(([code]) => code);
  const {include = [], exclude = []} = section.companion ?? {};
  const topics = topicCodes.filter(code =>
    (inherited.includes(code) || include.includes(code)) && !exclude.includes(code));
  return { topics, completed: !!section.companion || topics.length > 0 };
}

// Keep conversation choices separate from the underlying hobbies. A person
// can enjoy a hobby without wanting to discuss it. Never delete their hobby.
export function overrides(section: Section, selected: string[]) {
  const inherited = readInterests({hobbies: section.hobbies}).topics;
  return {
    include: selected.filter(code => !inherited.includes(code)),
    exclude: inherited.filter(code => !selected.includes(code)),
  };
}
