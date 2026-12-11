import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(new URL("./0151_bc_register_touch_memory_engine_batch.sql", import.meta.url), "utf8");
const statements = sql.split("\n").filter((line) => !/^\s*--/.test(line)).join("\n");

describe("0151 — inactive Touch memory engine registration", () => {
  it("registers exactly the three direct memory games inactive", () => {
    for (const key of ["memory_match", "word_recall", "sequence_memory"]) expect(statements).toContain(`('${key}'`);
    expect(statements.match(/false, false\)/g)).toHaveLength(6); // insert plus expected-definition guard
    expect(statements).toContain("a.is_active is distinct from e.is_active");
  });

  it("creates five engine levels per activity with the intended legacy bands", () => {
    expect(statements).toMatch(/cross join generate_series\(1, 5\)/);
    expect(statements).toContain("activity_key = 'memory_match' then 8 else 4");
    expect(statements).toContain("missing or conflicting level definitions");
  });

  it("adds no content, programme slot or enrollment", () => {
    expect(statements).not.toMatch(/insert\s+into\s+public\.bc_content_items/i);
    expect(statements).not.toMatch(/(?:insert\s+into|update|delete\s+from)\s+public\.bc_programs/i);
    expect(statements).not.toMatch(/(?:insert\s+into|update|delete\s+from)\s+public\.bc_member_programs/i);
    expect(statements).toContain("content already exists; review it separately");
  });

  it("fails closed over every routing and scoring field", () => {
    for (const field of [
      "name", "area", "category", "mechanic", "needs_screen", "supports_screen",
      "voice_capable", "scoring_type", "response_fields", "baseline_relevant", "is_active",
    ]) expect(statements).toContain(`('${field}', a.${field} is distinct from e.${field})`);
  });

  it("is atomic", () => {
    expect(statements).toMatch(/^\s*begin;/im);
    expect(statements).toMatch(/^\s*commit;/im);
  });
});
