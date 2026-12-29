/**
 * The modules a person can choose. Keys match the confirmed catalogue in VYVA OS
 * (lib/confirmed-modules.mjs). `path` is the screen in this app; null means the
 * app has no screen for it yet, so it is shown as coming soon.
 */
export const MODULES = [
  { key: "medication", group: "health", path: "/meds" },
  { key: "vital_scan", group: "health", path: "/health/vitals" },
  { key: "symptoms_check", group: "health", path: "/health/symptom-check" },
  { key: "appointments_follow_up", group: "health", path: "/concierge/book-appointments" },
  { key: "check_in", group: "health", path: "/health/check-in" },
  { key: "rehabilitation", group: "health", path: "/social-rooms/morning-movement" },
  { key: "cognitive_brain_coach", group: "connection", path: "/mind-memory" },
  { key: "companionship", group: "connection", path: "/chat" },
  { key: "life_stories", group: "connection", path: "/life-book" },
  { key: "conversations_across_time", group: "discovery", path: null },
  { key: "story_adventures", group: "discovery", path: null },
  { key: "language_companion", group: "discovery", path: null },
  { key: "around_the_world", group: "discovery", path: null },
  { key: "learn_something_new", group: "discovery", path: "/learn" },
  { key: "concierge", group: "everyday", path: "/concierge" },
  { key: "trust_safety", group: "everyday", path: "/scam-guard" },
] as const;

export type ModuleKey = (typeof MODULES)[number]["key"];
export type ModuleGroup = (typeof MODULES)[number]["group"];
export type ModuleState = { key: ModuleKey; on: boolean; path: string | null };
export const LIFE_BOOK: ModuleKey = "life_stories";
/** Languages the Life Book speaks. The app also has Italian, where it is not offered. */
export const LIFE_BOOK_LANGUAGES: readonly string[] = ["en", "es", "de", "fr", "pt"];
