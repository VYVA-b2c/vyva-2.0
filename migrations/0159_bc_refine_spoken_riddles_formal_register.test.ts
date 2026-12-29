import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  new URL("./0159_bc_refine_spoken_riddles_formal_register.sql", import.meta.url),
  "utf8",
);
const statements = sql
  .split("\n")
  .filter((line) => !/^\s*--/.test(line))
  .join("\n");

describe("0159 — Spoken Riddles formal-register refinement", () => {
  it("pins the exact active multilingual banks and affected subsets", () => {
    expect(statements).toContain("source_rows<>696");
    for (const digest of [
      "7da5d3b79acef954e795517778beef1e",
      "6d5fb7b94e19d3dc235d42964567f37c",
      "2eb1d5a2d895220f30d9dca9692e104b",
      "f7c061d3466c732ae7d11dd9ada4a362",
      "18b57a7f664b1f9e4abc3042dbe586c4",
      "227e6e628800c8c50c0df44881226aa6",
    ]) expect(statements).toContain(digest);
    expect(statements).toContain("('de-DE',116)");
    expect(statements).toContain("('fr-FR',43)");
    expect(statements).toContain("('pt-PT',95)");
  });

  it("contains the reviewed corrections that defeated the earlier narrow scans", () => {
    for (const text of [
      "Sie sich zugehörig fühlen",
      "Drehen Sie sich",
      "vous m’entendez",
      "vous ne pouvez",
      "'Pendura'",
      "'Leva'",
      "Salta",
      "Muda",
      "Puxa",
    ]) expect(sql).toContain(text);
    expect(sql).not.toContain("pintas','pinta");
    expect(sql).not.toContain("voltas','volta");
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

  it("releases only the 254 successors and retires only their predecessors", () => {
    expect(statements).toContain("new_rows<>254");
    expect(statements).toContain("new_active<>254");
    expect(statements).toContain("retired_rows<>254");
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

  it("is atomic and documents owner-authorized AI review and rollback", () => {
    expect(statements).toMatch(/^\s*begin;/im);
    expect(statements).toMatch(/^\s*commit;/im);
    expect(sql).toContain("owner_authorized_ai_register_refinement_no_independent_native");
    expect(sql).toContain("Rollback (manual, reviewed)");
  });
});
