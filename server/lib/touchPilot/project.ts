import { extraKeys } from "../../../shared/thinkTouch.js";
type JsonObject = Record<string, unknown>;

function record(x: unknown): x is JsonObject {
  return (
    !!x &&
    typeof x === "object" &&
    Object.getPrototypeOf(x) === Object.prototype
  );
}
function label(x: unknown): x is string {
  return (
    typeof x === "string" &&
    x.length <= 160 &&
    x.trim().length > 0 &&
    x === x.trim() &&
    !Array.from(x).some(ch => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127)
  );
}
function numberValue(x: unknown): x is number {
  return (
    typeof x === "number" && Number.isSafeInteger(x) && Math.abs(x) <= 999999
  );
}

// Private pilot JSON in, fresh public JSON out. No nested source references,
// object spreads or fallback to the private payload, even for invalid items.
export function choicePublic(key: string, input: unknown): JsonObject | null {
  const numeric = key === "number_sequence_touch";
  const extra = extraKeys.some(k => k === key);
  if (!extra && !numeric && key !== "odd_one_out_touch") return null;
  if (!record(input)) return null;
  const { title, exit, retry, prompt, rounds } = input;
  if (
    ![title, exit, retry, prompt].every(label) ||
    !Array.isArray(rounds) ||
    rounds.length !== 5
  )
    return null;
  const result: JsonObject[] = [];
  for (const row of rounds) {
    if (
      !record(row) ||
      row.id !== "r" + (result.length + 1) ||
      !Array.isArray(row.choices) ||
      row.choices.length !== 4
    )
      return null;
    const choices: JsonObject[] = [];
    const values = new Set<string>();
    for (const option of row.choices) {
      if (!record(option) || option.id !== "c" + choices.length) return null;
      const value = option.value;
      if (numeric ? !numberValue(value) : !label(value)) return null;
      values.add(String(value).normalize("NFKC").toLowerCase());
      choices.push({ id: option.id, value });
    }
    if (values.size !== 4 || !choices.some((c) => c.id === row.answer))
      return null;
    const clean: JsonObject = { id: row.id, choices };
    if (extra && !Object.hasOwn(row, "question")) return null;
    if (Object.hasOwn(row, "question")) {
      if (numeric || !label(row.question)) return null;
      clean.question = row.question;
    }
    if (numeric) {
      if (!Array.isArray(row.series) || row.series.length !== 5) return null;
      const series = Array.from(row.series);
      if (!series.every(numberValue)) return null;
      clean.series = series;
    } else if ("series" in row) return null;
    result.push(clean);
  }
  return { title, exit, retry, prompt, rounds: result };
}
