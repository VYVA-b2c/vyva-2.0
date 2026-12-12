import type { JsonObject } from "../types.js";
import { asArray, asObject, pct, unscoreable } from "./types.js";
import type { ActivityScorer, ScoreInput, ScoreResult } from "./types.js";

type Rule = {
  rule: "color" | "shape" | "size" | "semantic_group";
  switchAfter: number;
  semanticGroup?: "living" | "food" | "nature";
};

function stringField(object: JsonObject, key: string): string | null {
  const value = object[key];
  return typeof value === "string" && value.length > 0 ? value : null;
}

function parseRules(payload: JsonObject): Rule[] | null {
  const entries = asArray(payload.rules);
  if (!entries?.length) return null;
  const rules: Rule[] = [];
  for (const entry of entries) {
    const object = asObject(entry);
    const rule = object && stringField(object, "rule");
    const switchAfter = object?.switch_after;
    if (!object || !["color", "shape", "size", "semantic_group"].includes(rule ?? "")
      || typeof switchAfter !== "number" || !Number.isInteger(switchAfter) || switchAfter < 1) return null;
    const semanticGroup = object.semantic_group_value;
    if (rule === "semantic_group"
      && !["living", "food", "nature"].includes(typeof semanticGroup === "string" ? semanticGroup : "")) return null;
    rules.push({
      rule: rule as Rule["rule"],
      switchAfter,
      ...(rule === "semantic_group" ? { semanticGroup: semanticGroup as Rule["semanticGroup"] } : {}),
    });
  }
  return rules;
}

function semanticCategory(attributes: JsonObject, group: Rule["semanticGroup"]): string | null {
  const semanticClass = stringField(attributes, "semantic_class");
  if (!semanticClass) return null;
  if (group === "living") return ["animal", "plant"].includes(semanticClass) ? "living" : "non_living";
  if (group === "food") return semanticClass === "food" ? "food" : "non_food";
  return ["tool", "vehicle", "building", "clothing"].includes(semanticClass) ? "man_made" : "nature";
}

function correctCategory(attributes: JsonObject, rule: Rule): string | null {
  if (rule.rule === "semantic_group") return semanticCategory(attributes, rule.semanticGroup);
  return stringField(attributes, rule.rule);
}

/**
 * Scores only the first raw choice for each served card. Rule changes,
 * correctness and switch handling are all reconstructed from the immutable
 * served payload and card assets; client verdicts and summary fields are
 * ignored.
 */
export const scoreCategorySort: ActivityScorer = (input: ScoreInput, raw: unknown): ScoreResult => {
  const cardIds = asArray(input.payload.card_ids);
  const rules = parseRules(input.payload);
  if (!cardIds?.length || cardIds.some((id) => typeof id !== "string")
    || new Set(cardIds).size !== cardIds.length || !rules) {
    return unscoreable("invalid served Category Sort payload");
  }

  const assets = new Map(input.assets.map((asset) => [asset.id, asset]));
  if (cardIds.some((id) => !assets.has(id as string))) {
    return unscoreable("a served Category Sort card asset is missing");
  }

  const firstChoices = new Map<string, string>();
  const rawObject = asObject(raw);
  for (const entry of asArray(rawObject?.choices) ?? []) {
    const choice = asObject(entry);
    const cardId = choice && stringField(choice, "card_id");
    const chosen = choice && stringField(choice, "chosen_category");
    if (cardId && chosen && cardIds.includes(cardId) && !firstChoices.has(cardId)) {
      firstChoices.set(cardId, chosen);
    }
  }

  let ruleIndex = 0;
  let consecutiveCorrect = 0;
  let cardsCorrect = 0;
  let switchesTotal = 0;
  let switchesHandled = 0;
  let adaptation: { remaining: number; handled: boolean } | null = null;

  for (let index = 0; index < cardIds.length; index += 1) {
    const cardId = cardIds[index] as string;
    const attributes = assets.get(cardId)!.attributes;
    const expected = correctCategory(attributes, rules[ruleIndex]);
    if (!expected) return unscoreable(`Category Sort card ${cardId} lacks a scoring attribute`);
    const correct = firstChoices.get(cardId) === expected;
    if (correct) cardsCorrect += 1;

    if (adaptation) {
      if (correct && !adaptation.handled) {
        adaptation.handled = true;
        switchesHandled += 1;
      }
      adaptation.remaining -= 1;
      if (correct || adaptation.remaining <= 0) adaptation = null;
    }

    consecutiveCorrect = correct ? consecutiveCorrect + 1 : 0;
    if (index < cardIds.length - 1 && correct && consecutiveCorrect >= rules[ruleIndex].switchAfter) {
      ruleIndex = (ruleIndex + 1) % rules.length;
      consecutiveCorrect = 0;
      switchesTotal += 1;
      adaptation = { remaining: 2, handled: false };
    }
  }

  const accuracy = pct(cardsCorrect, cardIds.length);
  const flexibility = switchesTotal ? pct(switchesHandled, switchesTotal) : 0;
  return {
    accuracyPct: Math.round(((accuracy + flexibility) / 2) * 100) / 100,
    score: Math.max(0, Math.min(1000, Math.round(accuracy * 6 + flexibility * 4))),
  };
};
