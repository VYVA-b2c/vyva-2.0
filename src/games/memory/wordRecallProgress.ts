import type { GameResult, MemoryGameVariantContent, MemoryGameVariant, MemoryGameLevel } from "./types";

export const recallPolicy = {
  first: 3,
  last: 6,
  rounds: 3,
  required: (n: number) => n,
};
export const legacyLevel = (words: number) => (words - 3) * 5 + 1;
export const sizeOf = (row: GameResult) => 3 + Math.floor((row.level - 1) / 5);
export const roundId = (row: GameResult) => row.clientResultId || row.variantId + "@" + row.completedAt;
export function recallRows(owner: string, rows: GameResult[], activity: "word_recall" | "sequence_memory" | "memory_match" | "number_memory" | "association_memory" = "word_recall") {
  const valid = rows.filter(
    (r) =>
      r?.userId === owner &&
      r.gameType === activity &&
      !("completed" in r && r.completed === false) &&
      !("abandoned" in r && r.abandoned === true) &&
      r.metadata?.completed !== false &&
      r.metadata?.abandoned !== true &&
      Number.isInteger(r.level) &&
      r.level >= 1 &&
      r.level <= (activity === "memory_match" ? 40 : activity === "number_memory" ? 30 : 20) &&
      Number.isFinite(Date.parse(r.completedAt)),
  );
  return [...new Map(valid.map((r) => [roundId(r), r])).values()].sort(
    (a, b) => Date.parse(b.completedAt) - Date.parse(a.completedAt) || roundId(a).localeCompare(roundId(b)),
  );
}
export function correctCount(r: GameResult) {
  const count = r.metadata?.correctCount;
  return typeof count === "number" && Number.isInteger(count) && count >= 0 && count <= sizeOf(r)
    ? count
    : r.accuracy === 100
      ? sizeOf(r)
      : null;
}
// The caller supplies unique completed rounds. Fold oldest first. A miss clears only the streak at the played stage.
export function earnedStages<T>(
  rows: T[],
  policy: { first: number; last: number; rounds: number },
  describe: (row: T) => { stage: number; floor: number; passed: boolean | null },
) {
  const counts: number[] = Array(policy.last + 1).fill(0);
  let unlocked = policy.first;
  for (const row of rows) {
    const { stage, floor, passed } = describe(row);
    unlocked = Math.max(unlocked, stage, Math.min(floor, policy.last));
    if (passed === null) continue;
    if (!passed) {
      counts[stage] = 0;
      continue;
    }
    counts[stage] = Math.min(policy.rounds, counts[stage] + 1);
    if (counts[stage] === policy.rounds) unlocked = Math.max(unlocked, Math.min(stage + 1, policy.last));
  }
  return { counts, unlocked };
}

// A legacy boundary pass or a later practice checkpoint can preserve an unlock without inventing rounds.
export function recallProgress(owner: string, rows: GameResult[]) {
  const history = recallRows(owner, rows);
  // Preserve previously earned levels separately. Old scores never seed a perfect streak.
  const previousWins = Array(recallPolicy.last + 1).fill(0);
  const progress = earnedStages([...history].reverse(), recallPolicy, (r) => {
    const stage = sizeOf(r);
    const version = r.metadata?.recallVersion;
    const checkpoint = r.metadata?.recallUnlocked;
    let floor = stage;
    if (
      (version === 1 || version === 2) &&
      typeof checkpoint === "number" &&
      Number.isInteger(checkpoint) &&
      checkpoint >= stage &&
      checkpoint <= recallPolicy.last
    )
      floor = checkpoint;
    if (version !== 2) {
      if ((correctCount(r) ?? 0) >= Math.round(stage * 0.8)) {
        if (
          (!version && r.level % 5 === 0) ||
          (version === 1 && ++previousWins[stage] >= recallPolicy.rounds)
        )
          floor = Math.max(floor, stage + 1);
      }
      return { stage, floor, passed: null };
    }
    const passed =
      r.metadata?.wordCount === stage &&
      r.metadata?.correctCount === recallPolicy.required(stage) &&
      r.score === 100 &&
      r.accuracy === 100 &&
      r.mistakes === 0;
    return { stage, passed, floor };
  });
  return { ...progress, history };
}

type Entry = { key: string; word: string; icon: string };
// Recombine reviewed targets locally. The source registry and shared payload stay immutable.
export function freshRecall(
  levels: MemoryGameLevel[],
  n: number,
  theme: string,
  language: GameResult["language"],
  history: GameResult[],
  random = Math.random,
): { variant: MemoryGameVariant; content: MemoryGameVariantContent } {
  const variants = levels.find((l) => l.level === legacyLevel(n))!.variants;
  const matches = variants.filter((v) => theme === "surprise" || v.content.es.payload.themeId === theme);
  const base = matches[Math.floor(random() * matches.length)] ?? variants[0];
  const source = base.content[language] ?? base.content.es;
  const themeId = source.payload.themeId;
  const entries = new Map<string, Entry>();
  const distractors = new Set<string>();
  for (const v of [base, ...levels.flatMap((level) => level.variants)]) {
    const p = (v.content[language] ?? v.content.es).payload;
    if (p.themeId !== themeId) continue;
    (p.words as string[]).forEach((word, i) => {
      const key = (v.content.es.payload.words as string[])[i];
      if (!entries.has(key)) entries.set(key, { key, word, icon: (p.wordIcons as string[])[i] });
    });
    (p.distractors as string[]).forEach((w) => distractors.add(w));
  }
  const recent = history
    .filter((r) => r.metadata?.themeId === themeId)
    .slice(0, 24)
    .map((r) => {
      const keys = r.metadata?.concepts;
      if (Array.isArray(keys)) return keys as string[];
      return (
        (levels.find((l) => l.level === r.level)?.variants.find((v) => v.id === r.variantId)?.content.es
          .payload.words as string[] | undefined) ?? []
      );
    });
  const lastSeen = (key: string) => {
    const i = recent.findIndex((keys) => keys.includes(key));
    return i < 0 ? Infinity : i;
  };
  const pool = [...entries.values()].sort((a, b) => lastSeen(b.key) - lastSeen(a.key));
  const fingerprint = (keys: string[]) => [...keys].sort().join("|");
  const used = new Set(recent.map(fingerprint));
  let selected = pool.slice(0, n);
  // Prefer disjoint rounds, then swap a single item to break short cycles in small themes.
  if (used.has(fingerprint(selected.map((e) => e.key)))) {
    outer: for (const extra of pool.slice(n))
      for (let i = n - 1; i >= 0; i--) {
        const candidate = selected.slice();
        candidate[i] = extra;
        if (!used.has(fingerprint(candidate.map((e) => e.key)))) {
          selected = candidate;
          break outer;
        }
      }
  }
  const words = selected.map((e) => e.word);
  const others = [...new Set([...pool.map((e) => e.word), ...distractors])].filter((w) => !words.includes(w));
  return {
    variant: base,
    content: {
      ...source,
      payload: {
        ...source.payload,
        words,
        wordIcons: selected.map((e) => e.icon),
        distractors: others.slice(0, n + 1),
        concepts: selected.map((e) => e.key),
      },
    },
  };
}
