import { getNumberMemoryRoundSpecs, isValidNumberMemorySequence, type NumberMemoryRound } from "../src/games/memory/numberMemoryData.js";

export const NUMBER_VERSION = "number-memory-v2-touch-1";
export const NUMBER_PILOT = "touch_number_memory_pilot_v1";
export const NUMBER_LANGUAGES = ["de", "en", "es", "fr", "pt"] as const;
type Locale = typeof NUMBER_LANGUAGES[number];
export function numberLocale(input: unknown): input is Locale {
  return NUMBER_LANGUAGES.some(code => code === input);
}

export function numberPreference(preference: unknown, language: unknown): Locale | null {
  const value = typeof preference === "string" && preference.trim() ? preference : language;
  if (typeof value !== "string") return null;
  const key = value.trim().toLowerCase();
  const aliases = new Map<string, Locale>([
    ["english","en"], ["german","de"], ["deutsch","de"], ["spanish","es"], ["español","es"],
    ["french","fr"], ["français","fr"], ["portuguese","pt"], ["português","pt"],
  ]);
  const code = aliases.get(key) ?? key.split(/[-_]/)[0];
  return numberLocale(code) ? code : null;
}

// Explicit projection. Never pass through author notes, expected answers or scores.
export function readNumberItem(p: Record<string, unknown>, language: unknown, level?: number) {
  const native = p.source_legacy_level;
  if (!numberLocale(language) || p.locale !== language || p.roundVersion !== "number_memory_v2" ||
      typeof native !== "number" || !Number.isInteger(native) || native < 1 || native > 30 ||
      (level !== undefined && level !== Math.ceil(native / 6)) ||
      typeof p.source_variant_id !== "string" || !new RegExp("^number_memory-l"+native+"-v([1-9]|1[0-2])$").test(p.source_variant_id) ||
      !Array.isArray(p.rounds) || p.rounds.length !== 3) return null;
  const specs = getNumberMemoryRoundSpecs(native);
  const rounds: NumberMemoryRound[] = [];
  for (const [i, spec] of specs.entries()) {
    const r = p.rounds[i];
    if (!r || r.id !== p.source_variant_id + "-r" + (i+1) || r.mode !== spec.mode ||
        typeof r.digits !== "string" || r.digits.length !== spec.length ||
        !isValidNumberMemorySequence(r.digits, spec.mode === "ascending") ||
        r.presentationMsPerDigit !== spec.presentationMsPerDigit) return null;
    rounds.push({ id:r.id, mode:spec.mode, digits:r.digits, presentationMsPerDigit:spec.presentationMsPerDigit });
  }
  return { locale:language, source_legacy_level:native, source_variant_id:p.source_variant_id,
    roundVersion:"number_memory_v2" as const, rounds };
}
