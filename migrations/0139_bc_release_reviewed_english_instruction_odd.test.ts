import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  new URL("./0139_bc_release_reviewed_english_instruction_odd.sql", import.meta.url),
  "utf8",
);

describe("reviewed English Instruction Following and Odd One Out release", () => {
  it("pins the staged editorial set and validates all five levels", () => {
    expect(sql).toContain("version = '2026-12-04.6-uk-editorial'");
    expect(sql).toContain("<> 27");
    expect(sql).toContain("generate_series(1, 5)");
    expect(sql).toContain('"difficulty_source":"content_level"');
    expect(sql).toContain("invalid_pointers <> 0");
    expect(sql).toContain("invalid_levels <> 0");
  });

  it("releases reviewed pointers without changing programs or enrollments", () => {
    expect(sql).toContain("reviewed_by = 'owner_approval_2026-12-10'");
    expect(sql).toContain("set is_active = true");
    expect(sql).not.toMatch(/insert into public\.bc_programs/i);
    expect(sql).not.toMatch(/insert into public\.bc_member_programs/i);
    expect(sql).toContain("an active enrollment already references a staged activity");
  });

  it("verifies exact release counts and zero drift", () => {
    expect(sql).toContain("instruction_rows <> 12");
    expect(sql).toContain("odd_rows <> 15");
    expect(sql).toContain("drift_rows <> 0");
  });
});
