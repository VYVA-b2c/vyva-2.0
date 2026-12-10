import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  new URL("./0143_bc_broaden_instruction_following.sql", import.meta.url),
  "utf8",
);

describe("0143 broad Instruction Following release", () => {
  it("requires the complete private reviewed source before promotion", () => {
    expect(sql).toContain("source_rows<>60");
    expect(sql).toContain("invalid_levels<>0");
    expect(sql).toContain("mechanic_count<10");
    expect(sql).toContain("old_active<>12");
  });

  it("keeps answer-bearing material out of the migration", () => {
    expect(sql).not.toContain("primary_answer");
    expect(sql).not.toContain("accepted_answers");
    expect(sql).toContain("private review path");
  });

  it("fails closed around active enrollment and runtime linkage", () => {
    expect(sql).toContain("mp.state='active'");
    expect(sql).toContain("slot->>'activityKey'='instruction_follow'");
    expect(sql).toContain("new_runtime<>60");
    expect(sql).toContain("total_runtime<>72");
    expect(sql).toContain("drift_rows<>0");
  });

  it("promotes only the named version with the existing scorer contract", () => {
    expect(sql).toContain("version='2026-12-10.2-instruction-broad-en'");
    expect(sql).toContain("i.scorer_key='accepted_phrase'");
    expect(sql).toContain("i.scorer_version=2");
    expect(sql).toContain("owner_directed_broadening_2026-12-10");
  });
});
