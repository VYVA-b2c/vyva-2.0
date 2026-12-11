import { readFileSync } from "node:fs";
import { describe,expect,it } from "vitest";

const sql=readFileSync(new URL("./0145_bc_release_ai_reviewed_de_es_voice_banks.sql",import.meta.url),"utf8");

describe("0145 German and Spanish Voice release",()=>{
  it("pins both exact reviewed banks",()=>{
    expect(sql).toContain("e81e401f0cd1e804a8c3a07455ece2cf");
    expect(sql).toContain("ba3550cdeab6ddaf82ea0337e88d262b");
    expect(sql).toContain("source_rows<>840");
    expect(sql).toContain("n<>12");
  });
  it("records the review limitation rather than claiming native certification",()=>{
    expect(sql).toContain("owner_authorized_ai_review_no_independent_native_2026-12-11");
    expect(sql).toContain("No independent native-speaker certification is");
  });
  it("preserves every scorer contract",()=>{
    for(const scorer of ["numeric_match","accepted_phrase","spoken_count","engagement_only"])
      expect(sql).toContain(`scorer_key<>'${scorer}'`);
  });
  it("contains no answer-bearing content",()=>{
    expect(sql).not.toContain("primary_answer");
    expect(sql).not.toContain("accepted_answers");
    expect(sql).not.toContain("answer_key");
  });
  it("fails closed on enrollment, linkage, drift, totals and runtime eligibility",()=>{
    for(const marker of ["unsafe_enrollments<>0","not s.is_synthetic","completed_at is null","new_rows<>840","bad_links<>0","drift_rows<>0","bad_totals<>0","runtime_rows<>840"])
      expect(sql).toContain(marker);
  });
  it("does not alter programmes or enrollments",()=>{
    expect(sql).not.toMatch(/insert into public\.bc_programs/i);
    expect(sql).not.toMatch(/update public\.bc_programs/i);
    expect(sql).not.toMatch(/insert into public\.bc_member_programs/i);
  });
});
