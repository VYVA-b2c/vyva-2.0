import { asArray, asObject, pct, unscoreable } from "./types.js";
import type { ActivityScorer, ScoreInput } from "./types.js";

/**
 * Payload: `{ persona_ids: [uuid] }`. The names live on the content assets as
 * `labels.name_es` / `name_de` / `name_en`, so the name-to-persona mapping is
 * server-side data the client cannot assert.
 *
 * Response contract:
 *   { picks: [{ prompt_name: "Diego", chosen_persona_id: "uuid" }] }
 *
 * The member is shown a name and picks the face. The server resolves
 * `prompt_name` to its persona through the assets and checks the pick against
 * it. A client reporting `n2f_correct` is not scored — the counts were the
 * client's own verdict, which is what this replaces.
 *
 * Denominator is the number of personas served, not the number of picks sent.
 * Three correct picks out of five faces is 60%.
 */
function nameIndex(input: ScoreInput): Map<string, string> {
  const served = new Set((asArray(input.payload.persona_ids) ?? []).filter((id): id is string => typeof id === "string"));
  const keys = [`name_${input.language}`, "name_en"];
  const index = new Map<string, string>();
  const ambiguous = new Set<string>();
  for (const asset of input.assets) {
    if (!served.has(asset.id)) continue;
    for (const key of keys) {
      const name = asset.labels[key];
      if (typeof name !== "string" || !name.trim()) continue;
      const normalised = name.trim().toLocaleLowerCase();
      const existing = index.get(normalised);
      if (existing && existing !== asset.id) ambiguous.add(normalised);
      else index.set(normalised, asset.id);
      break;
    }
  }
  // A name shared by two served personas cannot identify one of them.
  for (const name of ambiguous) index.delete(name);
  return index;
}

export const scoreFaceNameMatch: ActivityScorer = (input, raw) => {
  const servedIds = (asArray(input.payload.persona_ids) ?? []).filter((id): id is string => typeof id === "string");
  if (!servedIds.length) return unscoreable("served payload has no persona_ids");
  if (!input.assets.length) return unscoreable("served personas could not be resolved to assets");

  const response = asObject(raw);
  if (!response) return unscoreable("response is not an object");
  const picks = asArray(response.picks);
  if (!picks) return unscoreable("response has no picks array");

  const byName = nameIndex(input);
  if (!byName.size) return unscoreable("no served persona carries a usable name label");

  // ONE SCORED ANSWER PER PROMPT: the first valid pick for a prompt is the
  // answer and any later pick for that same prompt is discarded.
  //
  // Without this, crediting hits and ignoring misses means a client that sends
  // every served persona as a choice for every prompt scores 100% while
  // knowing nothing, and a client that records retries in its trace inflates
  // itself by accident. Flagged by review on PR #1315.
  const answered = new Map<string, string>();
  for (const entry of picks) {
    const pick = asObject(entry);
    if (!pick) continue;
    const promptName = typeof pick.prompt_name === "string" ? pick.prompt_name.trim().toLocaleLowerCase() : null;
    const chosen = typeof pick.chosen_persona_id === "string" ? pick.chosen_persona_id : null;
    if (!promptName || !chosen) continue;
    // A prompt naming someone who was not served, or a pick outside the served
    // set, is discarded rather than counted either way — and does not consume
    // the member's one answer for that prompt.
    if (!byName.has(promptName) || !servedIds.includes(chosen)) continue;
    if (answered.has(promptName)) continue;
    answered.set(promptName, chosen);
  }

  let correct = 0;
  for (const [promptName, chosen] of answered) {
    if (byName.get(promptName) === chosen) correct += 1;
  }

  return { accuracyPct: pct(correct, servedIds.length), score: null };
};
