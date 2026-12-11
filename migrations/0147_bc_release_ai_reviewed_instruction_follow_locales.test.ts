import { readFileSync } from "node:fs";
import { describe,expect,it } from "vitest";

const sql=readFileSync(new URL("./0147_bc_release_ai_reviewed_instruction_follow_locales.sql",import.meta.url),"utf8");

describe("0147 localized Instruction Following release",()=>{
  it("pins all four exact reviewed banks and provenance",()=>{
    for(const digest of [
      "2872f1906c72759c5a05e1265ba8dfb5",
      "69d57ee0f4b17795cb05f665cc7216fc",
      "489c8eb02f341649fae0ea97e851fdf7",
      "9649b7c0286fbfd3f2f17557345d2c10"
    ]) expect(sql).toContain(digest);
    expect(sql).toContain("source_rows<>240");
    expect(sql).toContain("seed_rows<>4");
    expect(sql).toContain("n<>12");
    expect(sql).toContain("2026-12-10.2-instruction-broad-en");
  });
  it("records the review limitation rather than claiming native certification",()=>{
    expect(sql).toContain("owner_authorized_ai_review_no_independent_native_2026-12-11");
    expect(sql).toContain("No independent");
  });
  it("pins the accepted-phrase runtime contract",()=>{
    expect(sql).toContain("scorer_key<>'accepted_phrase'");
    expect(sql).toContain("a.scoring_type='accepted_phrase'");
    expect(sql).toContain("runtime_rows<>240");
  });
  it("contains no answer-bearing content",()=>{
    expect(sql).not.toContain("primary_answer");
    expect(sql).not.toContain("accepted_answers");
    expect(sql).not.toContain("answer_key");
  });
  it("fails closed on enrollment, linkage, review identity, drift and totals",()=>{
    for(const marker of ["unsafe_enrollments<>0","not s.is_synthetic","completed_at is null","bad_links<>0","reviewed_by<>","drift_rows<>0","bad_totals<>0"])
      expect(sql).toContain(marker);
  });
  it("does not alter programmes or enrollments",()=>{
    expect(sql).not.toMatch(/insert into public\.bc_programs/i);
    expect(sql).not.toMatch(/update public\.bc_programs/i);
    expect(sql).not.toMatch(/insert into public\.bc_member_programs/i);
  });
});
