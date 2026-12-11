import { readFileSync } from "node:fs";
import { describe,expect,it } from "vitest";
const sql=readFileSync(new URL("./0144_bc_expand_seven_english_voice_banks.sql",import.meta.url),"utf8");
describe("0144 seven English Voice expansions",()=>{
  it("requires all 420 private rows and balanced levels",()=>{expect(sql).toContain("source_rows<>420");expect(sql).toContain("n<>12");});
  it("pins the exact reviewed private bank",()=>{expect(sql).toContain("c643193862537e880cf31f39f0e5ff0a");expect(sql).toContain("string_agg(content_hash");});
  it("preserves every scorer contract",()=>{for(const scorer of ["numeric_match","accepted_phrase","spoken_count","engagement_only"]) expect(sql).toContain(`scorer_key<>'${scorer}'`);});
  it("contains no answer-bearing content",()=>{expect(sql).not.toContain("primary_answer");expect(sql).not.toContain("accepted_answers");expect(sql).not.toContain("answer_key->");});
  it("fails closed on unknown or non-synthetic enrollment, open sessions, linkage, drift and totals",()=>{for(const marker of ["unsafe_enrollments<>0","not s.is_synthetic","completed_at is null","new_rows<>420","bad_links<>0","drift_rows<>0","bad_totals<>0"]) expect(sql).toContain(marker);});
});
