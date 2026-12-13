import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  new URL("./0160_bc_refine_spoken_riddles_es_formal_register.sql", import.meta.url),
  "utf8",
);
const statements = sql
  .split("\n")
  .filter((line) => !/^\s*--/.test(line))
  .join("\n");

describe("0160 — Spanish Spoken Riddles formal-register refinement", () => {
  it("pins the exact active Spanish bank and seven-row subset", () => {
    expect(statements).toContain("source_rows<>232");
    expect(statements).toContain("affected_rows<>7");
    expect(statements).toContain("0b4d87a1c117d5eed8a5330d66849197");
    expect(statements).toContain("eb649a63aa1a356617f5a65baecdcd99");
  });

  it("contains every reviewed formal-register correction", () => {
    for (const text of [
      "arrugarle la cara sin tocarle",
      "mientras usted duerme",
      "le doy la bienvenida",
      "usted me lo pida",
      "Me desnuda antes de cocinarme",
      "después de usted",
      "en su bolsillo",
    ]) expect(sql).toContain(text);
  });

  it("fails closed on served or open-session planned predecessors", () => {
    expect(statements).toContain("served<>0");
    expect(statements).toContain("planned_open_sessions<>0");
    expect(statements).toContain("jsonb_array_elements_text");
    expect(statements).toContain("s.completed_at is null");
    expect(statements).toContain("not s.abandoned");
  });

  it("copies private scorer and accepted-answer data without embedding it", () => {
    expect(statements).toMatch(/i\.scorer_key,i\.scorer_version,i\.max_points,i\.answer_key/);
    expect(statements).toContain("n.answer_key is distinct from o.answer_key");
    expect(statements).not.toMatch(/jsonb_build_object\s*\(\s*'primary'/i);
    expect(statements).not.toMatch(/accepted_answers|primary_answer/i);
  });

  it("releases and retires exactly seven rows", () => {
    expect(statements).toContain("new_rows<>7");
    expect(statements).toContain("new_active<>7");
    expect(statements).toContain("retired_rows<>7");
    expect(statements).toContain("old_levelled<>0");
    expect(statements).toContain("bad_distribution<>0");
  });

  it("does not alter programmes, enrollments, activities or sessions", () => {
    expect(statements).not.toMatch(/(?:insert into|update|delete from)\s+public\.bc_programs/i);
    expect(statements).not.toMatch(/(?:insert into|update|delete from)\s+public\.bc_member_programs/i);
    expect(statements).not.toMatch(/(?:insert into|update|delete from)\s+public\.bc_sessions/i);
    expect(statements).not.toMatch(/(?:insert into|update|delete from)\s+public\.bc_activities/i);
    expect(statements).toContain("active_pointer_delta<>0");
    expect(statements).toContain("drift_delta<>0");
    expect(statements).toContain("programmes_changed<>0");
    expect(statements).toContain("enrollments_changed<>0");
  });

  it("is atomic and records review provenance and rollback", () => {
    expect(statements).toMatch(/^\s*begin;/im);
    expect(statements).toMatch(/^\s*commit;/im);
    expect(sql).toContain("owner_authorized_ai_register_refinement_no_independent_native");
    expect(sql).toContain("Rollback (manual, reviewed)");
  });
});
