import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const scorerSql = readFileSync(
  new URL("./0136_bc_correct_voice_scorer_declarations.sql", import.meta.url),
  "utf8",
);
const stagingSql = readFileSync(
  new URL("./0137_bc_stage_instruction_follow_odd_one_out.sql", import.meta.url),
  "utf8",
);

describe("Brain Coach content-library completion migrations", () => {
  it("corrects only the three known stale scorer declarations", () => {
    expect(scorerSql).toContain("('word_order', 'accepted_phrase')");
    expect(scorerSql).toContain("('target_count', 'spoken_count')");
    expect(scorerSql).toContain("('opposites', 'accepted_phrase')");
    expect(scorerSql).toContain("levelled editorial content disagrees");
    expect(scorerSql).not.toMatch(/set\s+is_active/i);
  });

  it("pins the exact 27-item English candidate set", () => {
    expect(stagingSql).toContain("instruction_count <> 12 or odd_count <> 15");
    expect(stagingSql).toContain("2026-12-04.6-uk-editorial");
    expect(stagingSql).toContain("scorer_key = 'accepted_phrase'");
    expect(stagingSql).toContain("scorer_version = 2");
    expect(stagingSql).toContain("pointers <> 27 or distinct_sources <> 27");
  });

  it("keeps activities and content unreleased", () => {
    expect(stagingSql).toMatch(/jsonb_build_object\('editorial_item_id', i\.id\),\s*\n\s*false/i);
    expect(stagingSql).toContain("and is_active");
    expect(stagingSql).not.toMatch(/set\s+is_active\s*=\s*true/i);
    expect(stagingSql).not.toMatch(/insert into public\.bc_program/i);
  });

  it("fails closed over pre-existing conflicting rows", () => {
    expect(stagingSql).toContain("on conflict (activity_key, level) do nothing");
    expect(stagingSql).toContain("missing or conflicting voice level definitions");
    expect(stagingSql).toContain("staged pointers are incomplete, duplicated or conflicting");
  });
});
