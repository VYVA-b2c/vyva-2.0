import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  new URL("./0142_bc_release_curious_minds_participation.sql", import.meta.url),
  "utf8",
);

describe("Curious Minds participation release", () => {
  it("releases only the 41 answerless English prompts", () => {
    expect(sql).toContain("kind='prompt'");
    expect(sql).toContain("c.answer is null");
    expect(sql).toContain("<>41");
    expect(sql).toContain("kind='hook')<>50");
    expect(sql).toContain("jsonb_build_object('participation',true)");
  });

  it("adds a non-performance completion status", () => {
    expect(sql).toContain("'participated'");
    expect(sql).toContain("status = 'participated' and max_points = 0");
    expect(sql).toContain("scorer_key = 'engagement_only'");
    expect(sql).toContain("scoring_type='engagement_only'");
    expect(sql).toContain("max_points = 0");
  });

  it("keeps programs unchanged and verifies all five content bands", () => {
    expect(sql).not.toMatch(/insert into public\.bc_programs/i);
    expect(sql).not.toMatch(/insert into public\.bc_member_programs/i);
    expect(sql).toContain("items not between 8 and 9");
    expect(sql).toContain("editorial_rows<>41 or runtime_rows<>41");
    expect(sql).toContain("drift_rows<>0");
  });
});
