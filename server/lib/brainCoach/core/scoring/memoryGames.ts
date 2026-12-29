import { asArray, asObject, pct, unscoreable } from "./types.js";
import type { ActivityScorer } from "./types.js";

function strings(value: unknown): string[] | null {
  const values = asArray(value);
  return values?.every((entry) => typeof entry === "string") ? values as string[] : null;
}

function normalized(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function pairIds(value: unknown): string[] | null {
  const items = asArray(value);
  if (!items?.length) return null;
  const ids = items.map((item) => {
    const object = asObject(item);
    return typeof object?.id === "string" && object.id ? object.id : null;
  });
  return ids.every((id): id is string => id !== null) && new Set(ids).size === ids.length ? ids : null;
}

/**
 * Payload: `{ pair_items: [{ id, ... }] }`.
 * Response: `{ reveals: [pairItemId, pairItemId, ...] }` — every flip.
 *
 * A pair may score once only. Failed attempts increase the denominator, while
 * the number of pairs always comes from the served payload.
 */
export const scoreMemoryMatch: ActivityScorer = (input, raw) => {
  const servedIds = pairIds(input.payload.pair_items);
  if (!servedIds) return unscoreable("served payload has no unique pair_items");
  const response = asObject(raw);
  const reveals = response ? strings(response.reveals) : null;
  if (!reveals) return unscoreable("response has no reveals array");

  const allowed = new Set(servedIds);
  const matched = new Set<string>();
  let errors = 0;
  for (let index = 0; index + 1 < reveals.length; index += 2) {
    const first = reveals[index];
    const second = reveals[index + 1];
    if (allowed.has(first) && first === second && !matched.has(first)) matched.add(first);
    else errors += 1;
  }
  const accuracyPct = pct(matched.size, servedIds.length + errors);
  const completionPct = pct(matched.size, servedIds.length);
  const score = Math.round((completionPct * 0.6 + accuracyPct * 0.4) * 100) / 100;
  return { accuracyPct, score };
};

/** Payload words are the answer set; the client sends only its selections. */
export const scoreWordRecall: ActivityScorer = (input, raw) => {
  const targets = strings(input.payload.words);
  if (!targets?.length) return unscoreable("served payload has no words");
  const response = asObject(raw);
  const selected = response ? strings(response.selected_words) : null;
  if (!selected) return unscoreable("response has no selected_words array");

  const targetKeys = targets.map(normalized);
  if (targetKeys.some((word) => !word) || new Set(targetKeys).size !== targetKeys.length) {
    return unscoreable("served words are empty or duplicate after normalization");
  }
  const uniqueSelected = selected
    .map(normalized)
    .filter((word, index, values) => word && values.indexOf(word) === index);
  const correct = targetKeys.filter((word) => uniqueSelected.includes(word)).length;
  const wrong = uniqueSelected.filter((word) => !targetKeys.includes(word)).length;
  const recognition = correct / Math.max(1, targets.length + wrong);
  const challengeKind = input.payload.challenge_kind ?? input.payload.challengeKind;
  let accuracy = recognition;
  if (challengeKind === "order") {
    const ordered = uniqueSelected.reduce((count, word, index) => count + (word === targetKeys[index] ? 1 : 0), 0);
    accuracy = recognition * 0.7 + (ordered / targetKeys.length) * 0.3;
  } else if (challengeKind === "first") {
    accuracy = recognition * 0.8 + (uniqueSelected[0] === targetKeys[0] ? 0.2 : 0);
  }
  const accuracyPct = Math.round(accuracy * 10000) / 100;
  return { accuracyPct, score: accuracyPct };
};

/** Payload owns the expected sequence, including whether recall is reversed. */
export const scoreSequenceMemory: ActivityScorer = (input, raw) => {
  const sequence = strings(input.payload.sequence);
  if (!sequence?.length) return unscoreable("served payload has no sequence");
  const response = asObject(raw);
  const taps = response ? strings(response.taps) : null;
  if (!taps) return unscoreable("response has no taps array");
  const expected = input.payload.reverse === true ? [...sequence].reverse() : sequence;
  const correct = expected.reduce((count, tile, index) => count + (taps[index] === tile ? 1 : 0), 0);
  const accuracyPct = pct(correct, expected.length);
  return { accuracyPct, score: accuracyPct };
};
