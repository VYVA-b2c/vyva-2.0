import { readFileSync } from "node:fs";
import { describe,expect,it } from "vitest";

const sql=readFileSync(new URL("./0148_bc_refine_translated_spoken_riddle_answers.sql",import.meta.url),"utf8");

describe("0148 translated Spoken Riddles answer refinement",()=>{
  it("pins the four exact private editorial banks",()=>{
    for(const digest of [
      "b85f9383b5b9e94d5925e6f6a7a42155",
      "2d6614653200684261a48c31d9f64fe2",
      "eea67b8019a6afb63105480eb08588b9",
      "214cb850a1ce7309ff207eda52c41f7e"
    ]) expect(sql).toContain(digest);
    expect(sql).toContain("source_rows<>362");
    expect(sql).toContain("seed_rows<>4");
  });

  it("replaces only mapped rows and preserves every level",()=>{
    expect(sql).toContain("mapped_rows<>362");
    expect(sql).toContain("active_old<>362");
    expect(sql).toContain("replaced_inactive<>362");
    expect(sql).toContain("level_changes<>0");
    expect(sql).toContain("o.derives_from_source_id=n.derives_from_source_id");
  });

  it("records the review boundary without claiming difficulty or native review",()=>{
    expect(sql).toContain("levels unchanged and still unreviewed");
    expect(sql).toContain("No independent native-speaker certification is claimed");
    expect(sql).toContain("owner_authorized_ai_answer_refinement_levels_unreviewed_2026-12-11");
  });

  it("preserves the full active riddle bank and runtime contract",()=>{
    expect(sql).toContain("bad_locale_totals<>0");
    expect(sql).toContain("total_active<>1160");
    expect(sql).toContain("runtime_rows<>362");
    expect(sql).toContain("unknown_zero<>362");
    expect(sql).toContain("drift_rows<>0");
  });

  it("contains no answer-bearing content",()=>{
    expect(sql).not.toContain("primary_answer");
    expect(sql).not.toContain("accepted_answers");
    expect(sql).not.toContain("answer_key");
  });

  it("does not alter programmes or enrollments",()=>{
    expect(sql).not.toMatch(/insert into public\.bc_programs/i);
    expect(sql).not.toMatch(/update public\.bc_programs/i);
    expect(sql).not.toMatch(/insert into public\.bc_member_programs/i);
    expect(sql).not.toMatch(/update public\.bc_member_programs/i);
  });
});
