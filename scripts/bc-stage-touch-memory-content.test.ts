import { describe, expect, it } from "vitest";
import {
  buildTouchMemoryRows,
  summarizeTouchMemoryRows,
  TOUCH_MEMORY_CONTENT_VERSION,
} from "./bc-stage-touch-memory-content";

const rows = buildTouchMemoryRows();

describe("Touch memory content staging", () => {
  it("builds every existing six-locale variant exactly once", () => {
    expect(summarizeTouchMemoryRows(rows)).toEqual([
      { activity: "memory_match", rows: 2880, languages: 6, engineLevels: [1, 2, 3, 4, 5] },
      { activity: "word_recall", rows: 1200, languages: 6, engineLevels: [1, 2, 3, 4, 5] },
      { activity: "sequence_memory", rows: 1200, languages: 6, engineLevels: [1, 2, 3, 4, 5] },
    ]);
    expect(rows).toHaveLength(5280);
    expect(new Set(rows.map((row) => `${row.activity_key}|${row.language}|${row.payload.source_variant_id}`)).size).toBe(5280);
  });

  it("maps the website ladders into five complete engine bands", () => {
    const maxLegacy = (activity: string, level: number) => Math.max(...rows
      .filter((row) => row.activity_key === activity && row.level === level)
      .map((row) => Number(row.payload.source_legacy_level)));
    expect([1, 2, 3, 4, 5].map((level) => maxLegacy("memory_match", level))).toEqual([8, 16, 24, 32, 40]);
    expect([1, 2, 3, 4, 5].map((level) => maxLegacy("word_recall", level))).toEqual([4, 8, 12, 16, 20]);
    expect([1, 2, 3, 4, 5].map((level) => maxLegacy("sequence_memory", level))).toEqual([4, 8, 12, 16, 20]);
  });

  it("emits the canonical payload names the engine components and scorers consume", () => {
    const match = rows.find((row) => row.activity_key === "memory_match")!;
    const words = rows.find((row) => row.activity_key === "word_recall")!;
    const sequence = rows.find((row) => row.activity_key === "sequence_memory")!;
    expect(match.payload).toHaveProperty("pair_items");
    expect(match.payload).not.toHaveProperty("pairItems");
    expect(words.payload).toHaveProperty("challenge_kind");
    expect(words.payload).not.toHaveProperty("challengeKind");
    expect(sequence.payload).toHaveProperty("tempo_ms");
    expect(sequence.payload).not.toHaveProperty("tempoMs");
  });

  it("pins one explicit content version and carries no release claim", () => {
    expect(rows.every((row) => row.content_version === TOUCH_MEMORY_CONTENT_VERSION)).toBe(true);
    expect(rows.some((row) => "is_active" in row || "reviewed_by" in row || "reviewed_at" in row)).toBe(false);
  });
});
