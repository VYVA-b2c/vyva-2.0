import { readFileSync } from "node:fs";
import { describe,expect,it } from "vitest";

const sql=readFileSync(new URL("./0146_bc_release_ai_reviewed_fr_pt_voice_banks.sql",import.meta.url),"utf8");

describe("0146 French and Portuguese Voice release",()=>{
  it("pins both exact reviewed banks and provenance",()=>{
    expect(sql).toContain("2c9397e5bc73466b0618ff2c860f1d7d");
    expect(sql).toContain("2473b6502a53a14aecde15736cbe82c5");
    expect(sql).toContain("source_rows<>840");
    expect(sql).toContain("seed_rows<>14");
    expect(sql).toContain("bad_seeds<>0");
    expect(sql).toContain("n<>12");
  });
  it("records the review limitation rather than claiming native certification",()=>{
    expect(sql).toContain("owner_authorized_ai_review_no_independent_native_2026-12-11");
    expect(sql).toContain("No independent native-speaker");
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
  it("fails closed on enrollment, linkage, review identity, drift, totals and runtime eligibility",()=>{
    for(const marker of ["unsafe_enrollments<>0","not s.is_synthetic","completed_at is null","new_rows<>840","bad_links<>0","reviewed_by<>","drift_rows<>0","bad_totals<>0","runtime_rows<>840"])
      expect(sql).toContain(marker);
  });
  it("does not alter programmes or enrollments",()=>{
    expect(sql).not.toMatch(/insert into public\.bc_programs/i);
    expect(sql).not.toMatch(/update public\.bc_programs/i);
    expect(sql).not.toMatch(/insert into public\.bc_member_programs/i);
  });
});
