export type BrainCoachArea =
  | "memory"
  | "attention"
  | "executive_function"
  | "language"
  | "processing_speed"
  | "spatial_navigation"
  | "sensory"
  | "knowledge";

export const DOMAIN_TO_AREA: Record<string, BrainCoachArea | null> = {
  memory: "memory",
  episodic_memory: "memory",
  visual_memory: "memory",
  associative_memory: "memory",
  comprehension_memory: "memory",
  working_memory: "memory",
  prospective_memory: "memory",
  social_recognition: "memory",
  attention: "attention",
  auditory_attention: "attention",
  executive_function: "executive_function",
  divergent_thinking: "language",
  language: "language",
  processing_speed: "processing_speed",
  spatial_navigation: "spatial_navigation",
  sensory: "sensory",
  knowledge: "knowledge",
  arousal_regulation: null,
};

/**
 * The engine's five areas, as `bc_activities.area` and
 * `bc_member_area_levels.area` constrain them. The eight `BrainCoachArea`
 * values above are the domain vocabulary the games report in and are not
 * changed: five is what the engine and the member see.
 *
 * Decided 30 Nov 2026. Until then the two taxonomies coexisted with nothing
 * mapping between them, so any code crossing from a game's domain to the
 * engine was guessing.
 *
 * **Use this only at the reporting boundary** — where a surface that speaks the
 * eight domain names has to show engine data, such as `brainCoachReport.ts`,
 * the caregiver panel, or `cognitive_session_index`. The engine never needs it
 * while playing: the slot filler reads `area` straight off `bc_activities` and
 * `bc_session_steps.area` is written from there. Applying it twice in one path
 * is how the two taxonomies drifted apart in the first place.
 */
export type BrainCoachEngineArea = "memory" | "words" | "focus" | "thinking" | "calm";

const AREA_TO_ENGINE_AREA: Record<BrainCoachArea, BrainCoachEngineArea> = {
  memory: "memory",
  attention: "focus",
  processing_speed: "focus",
  executive_function: "thinking",
  knowledge: "thinking",
  language: "words",
  // scent_memory is reminiscence, not a drill; listen_closely already sits in focus.
  sensory: "calm",
  // Memorise-then-reproduce by mechanic, spatial only by content.
  spatial_navigation: "memory",
};

/** Null only for a domain with no engine area, as `arousal_regulation` had none. */
export function engineAreaForDomain(domain?: string | null): BrainCoachEngineArea | null {
  if (!domain) return null;
  if (domain === "arousal_regulation") return "calm";
  const area = areaForDomain(domain);
  return area ? AREA_TO_ENGINE_AREA[area] : null;
}

export function engineAreaForArea(area: BrainCoachArea): BrainCoachEngineArea {
  return AREA_TO_ENGINE_AREA[area];
}

export const NON_GAME_ACTIVITY_TYPES = new Set(["breath_garden", "relax_breathe"]);
export const PARTICIPATION_ONLY_ACTIVITY_TYPES = new Set(["scent_memory", "curious_minds"]);

export function areaForDomain(domain?: string | null): BrainCoachArea | null {
  if (!domain || !Object.prototype.hasOwnProperty.call(DOMAIN_TO_AREA, domain)) return null;
  return DOMAIN_TO_AREA[domain] ?? null;
}

export function reportAccuracy(activityType?: string | null, accuracyPct?: number | null): number | null {
  if (!activityType || PARTICIPATION_ONLY_ACTIVITY_TYPES.has(activityType)) return null;
  return typeof accuracyPct === "number" && Number.isFinite(accuracyPct) ? accuracyPct : null;
}
