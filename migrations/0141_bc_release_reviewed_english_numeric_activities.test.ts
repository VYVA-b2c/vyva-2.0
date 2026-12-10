import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  new URL("./0141_bc_release_reviewed_english_numeric_activities.sql", import.meta.url),
  "utf8",
);

describe("reviewed English numeric activity release", () => {
  it("requires the private version and an even five-level distribution", () => {
    expect(sql).toContain("2026-12-10.1-numeric-en-reviewed");
    expect(sql).toContain("items <> 10");
    expect(sql).toContain("correct_scores <> 100");
    expect(sql).toContain("wrong_scores <> 100");
    expect(sql).toContain("duplicate_hashes <> 0");
  });

  it("promotes references without embedding content", () => {
    expect(sql).toContain("jsonb_build_object('editorial_item_id', i.id)");
    expect(sql).not.toContain("What number comes next");
    expect(sql).not.toContain("How many remain");
    expect(sql).not.toMatch(/insert into bc_editorial\.voice_practice_items/i);
  });

  it("activates only after checking enrollments and verifies zero drift", () => {
    expect(sql).toContain("an active enrollment already references a numeric activity");
    expect(sql).not.toMatch(/insert into public\.bc_programs/i);
    expect(sql).not.toMatch(/insert into public\.bc_member_programs/i);
    expect(sql).toContain("sequence_rows<>50");
    expect(sql).toContain("remaining_rows<>50");
    expect(sql).toContain("drift_rows<>0");
  });
});
