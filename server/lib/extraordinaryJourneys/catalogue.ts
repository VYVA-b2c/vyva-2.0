import catalogue from "../../../shared/extraordinaryJourneys/catalogue.json" with { type: "json" };
import type { JourneyLabels, JourneySettings } from "../../../shared/extraordinaryJourneys/settings.js";

type CatalogueEntry = {
  key: string;
  adventure: string;
  title: string;
  hidden?: boolean;
  labels?: JourneyLabels;
  variables: JourneyVariables;
};
type JourneyVariables = {
  journey_mode: string; historical_period?: string; destination?: string;
  historical_personality?: string; journey_theme?: string;
};
const entries: CatalogueEntry[] = catalogue;

// A release explicitly names the keys it switches on. Anything else does not become a destination.
export function reviewedJourneys(env: NodeJS.ProcessEnv = process.env) {
  const keys = new Set(env.VYVA_B2C_JOURNEYS_REVIEWED_KEYS?.split(",").map((key) => key.trim()));
  return entries.filter(({ key }) => keys.has(key));
}

export function publicJourneyChoices() {
  return reviewedJourneys().filter((journey) => !journey.hidden)
    .map(({ key, adventure, title, labels }) => ({ key, adventure, title, labels }));
}

type OpeningJourney = {
  title: string;
  adventure?: string;
  hidden?: boolean;
  variables: JourneyVariables;
};

export function initialJourney(settings: JourneySettings, next: string | null, taken: string[]): OpeningJourney | undefined {
  const suits = (text: string) => {
    const words = text.toLowerCase().split(/[^a-z]+/);
    return !settings.avoid_topics.some((topic) => words.includes(topic));
  };
  const reviewed = reviewedJourneys();
  const available = reviewed.filter(({ variables, title }) => suits(`${title} ${Object.values(variables).join(" ")}`));
  if (next) {
    const name = next.toLowerCase();
    const known = entries.find(({ title, key, variables }) =>
      name === title.toLowerCase() || name === key || name === variables.destination?.toLowerCase());
    if (known) {
      const match = available.find(({ key }) => key === known.key);
      return match && { ...match, hidden: false };
    }
    if (suits(next)) return { title: next, hidden: false, variables: { journey_mode: "conversation", journey_theme: next } };
    return undefined;
  }
  if (settings.adventure === "surprise" || settings.first_journey === "surprise") {
    const adventure = settings.adventure === "surprise" ? "past" : settings.adventure;
    const matches = available.filter((entry) => entry.adventure === adventure && !taken.includes(entry.title));
    return matches.find((entry) => entry.hidden) ?? matches[0];
  }
  return available.find(({ key, title }) => key === settings.first_journey && !taken.includes(title));
}
