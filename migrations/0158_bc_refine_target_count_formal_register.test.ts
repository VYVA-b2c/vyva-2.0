import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  new URL("./0158_bc_refine_target_count_formal_register.sql", import.meta.url),
  "utf8",
);
const statements = sql
  .split("\n")
  .filter((line) => !/^\s*--/.test(line))
  .join("\n");

describe("0158 — Target Counting formal-register refinement", () => {
  it("pins the source bank and refuses served or open-session planned content", () => {
    expect(statements).toContain("source_rows<>180");
    expect(statements).toContain("served<>0");
    expect(statements).toContain("planned_open_sessions<>0");
    expect(statements).toContain("jsonb_array_elements_text");
    expect(statements).toContain("s.completed_at is null");
    expect(statements).toContain("not s.abandoned");
    for (const digest of [
      "aee10cbc47984d4597cffb0811601073",
      "4d896acb6772b1531585f527dbf5214f",
      "c0d950256e4304191b08d32054b513e5",
    ]) expect(statements).toContain(digest);
  });

  it("changes only the three known instruction prefixes", () => {
    expect(statements).toContain("Hören Sie zu und zählen Sie,");
    expect(statements).toContain("Écoutez et comptez");
    expect(statements).toContain("Ouça e conte");
    expect(statements).toContain("bad_prompts<>0");
  });

  it("copies the private scorer and answer data rather than embedding it", () => {
    expect(statements).toMatch(/scorer_key,scorer_version,max_points,answer_key/);
    expect(statements).not.toMatch(/jsonb_build_object\s*\(\s*'primary'/i);
    expect(statements).not.toMatch(/accepted_answers|primary_answer/i);
    for (const digest of [
      "c49453fcd1a948ad4f7c734fb134202e",
      "768046d7c520d956427f032f90ace1b8",
      "b507a4a0b058a5afd355d61f175e35e1",
    ]) expect(statements).toContain(digest);
  });

  it("retires the old pointers and keeps the level distribution exact", () => {
    expect(statements).toContain("retired_rows<>180");
    expect(statements).toContain("old_levelled<>0");
    expect(statements).toContain("bad_distribution<>0");
    expect(statements).toContain("new_active<>180");
  });

  it("does not alter programmes, enrollments, activities or sessions", () => {
    expect(statements).not.toMatch(/(?:insert into|update|delete from)\s+public\.bc_programs/i);
    expect(statements).not.toMatch(/(?:insert into|update|delete from)\s+public\.bc_member_programs/i);
    expect(statements).not.toMatch(/(?:insert into|update|delete from)\s+public\.bc_sessions/i);
    expect(statements).not.toMatch(/(?:insert into|update|delete from)\s+public\.bc_activities/i);
    expect(statements).toContain("programmes_changed<>0");
    expect(statements).toContain("enrollments_changed<>0");
  });

  it("is atomic and documents rollback", () => {
    expect(statements).toMatch(/^\s*begin;/im);
    expect(statements).toMatch(/^\s*commit;/im);
    expect(sql).toContain("Rollback (manual");
  });
});
