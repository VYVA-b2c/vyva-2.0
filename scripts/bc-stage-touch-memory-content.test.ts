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

  it("keeps every generated payload structurally playable", () => {
    for (const row of rows) {
      expect(row.payload.title).toEqual(expect.any(String));
      expect(row.payload.prompt).toEqual(expect.any(String));
      expect(row.payload.source_variant_id).toEqual(expect.any(String));

      if (row.activity_key === "memory_match") {
        const pairs = row.payload.pair_items as Array<{ id: string }>;
        expect(pairs.length).toBeGreaterThanOrEqual(2);
        expect(new Set(pairs.map((pair) => pair.id)).size).toBe(pairs.length);
      } else if (row.activity_key === "word_recall") {
        const words = row.payload.words as string[];
        const distractors = row.payload.distractors as string[];
        expect(words.length).toBeGreaterThanOrEqual(2);
        expect(new Set([...words, ...distractors]).size).toBe(words.length + distractors.length);
      } else {
        const tiles = row.payload.tiles as Array<{ id: string }>;
        const sequence = row.payload.sequence as string[];
        const tileIds = new Set(tiles.map((tile) => tile.id));
        expect(sequence.length).toBeGreaterThanOrEqual(2);
        expect(sequence.every((tileId) => tileIds.has(tileId))).toBe(true);
      }
    }
  });

  it("pins one explicit content version and carries no release claim", () => {
    expect(rows.every((row) => row.content_version === TOUCH_MEMORY_CONTENT_VERSION)).toBe(true);
    expect(rows.some((row) => "is_active" in row || "reviewed_by" in row || "reviewed_at" in row)).toBe(false);
  });
});
