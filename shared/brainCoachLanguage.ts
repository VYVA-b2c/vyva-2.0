/**
 * Content language normalisation for the Brain Coach engine.
 *
 * `bc_content_items.language` holds `es`, `de`, `en` or null. `profiles.language`
 * does not: checked against Development on 30 Nov 2026 it holds a mix of `en`,
 * `English` and `Spanish`, and `profiles.language_preference` is set on one row
 * in eight. Matching content against the raw column silently returns nothing,
 * or worse serves the wrong language.
 *
 * `normalizeGameLanguage` in `server/routes/games.ts` is a plain whitelist
 * check, so `"English"` falls through to its `"es"` default and an English
 * speaker is served Spanish. That is a pre-existing bug on the legacy path and
 * is not fixed here; this function is what the engine path uses instead, and
 * the legacy helper should be replaced by it when those routes are retired.
 */
export const CONTENT_LANGUAGES = ["es", "de", "en"] as const;
export type ContentLanguage = (typeof CONTENT_LANGUAGES)[number];

export const DEFAULT_CONTENT_LANGUAGE: ContentLanguage = "es";

const ALIASES: Readonly<Record<string, ContentLanguage>> = {
  es: "es", spa: "es", spanish: "es", espanol: "es", español: "es", castellano: "es", "es-es": "es", "es-419": "es",
  de: "de", deu: "de", ger: "de", german: "de", deutsch: "de", "de-de": "de", "de-at": "de", "de-ch": "de",
  en: "en", eng: "en", english: "en", "en-us": "en", "en-gb": "en",
};

/**
 * Returns a content language, or the default when the value is unrecognised.
 * Pass the member's profile language and, where there is one, their explicit
 * preference — the preference wins when it resolves.
 */
export function normalizeContentLanguage(...values: Array<string | null | undefined>): ContentLanguage {
  for (const value of values) {
    if (typeof value !== "string") continue;
    const key = value.trim().toLocaleLowerCase();
    if (!key) continue;
    const direct = ALIASES[key];
    if (direct) return direct;
    // "es-ES-u-va-posix", "English (UK)" and similar: take the leading token.
    const lead = key.split(/[^a-zà-ÿ]+/u).find((part) => part.length > 0);
    if (lead && ALIASES[lead]) return ALIASES[lead];
  }
  return DEFAULT_CONTENT_LANGUAGE;
}

export function isContentLanguage(value: unknown): value is ContentLanguage {
  return typeof value === "string" && (CONTENT_LANGUAGES as readonly string[]).includes(value);
}
