import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const path = "migrations/0150_bc_release_ai_reviewed_riddle_levels.sql";
const sql = readFileSync(path, "utf8");
const decisions = [...sql.matchAll(/^ {2}\('(de-DE|es-ES|fr-FR|pt-PT)','([^']+)',([1-5]),([1-5]),'([^']+)'\)[,;]?$/gm)]
  .map((match) => ({ locale: match[1], item: match[2], prior: +match[3], reviewed: +match[4], reason: match[5] }));

describe("0150 translated Spoken Riddles level release", () => {
  it("contains exactly one complete decision for every translated item", () => {
    expect(decisions).toHaveLength(928);
    expect(new Set(decisions.map((row) => `${row.locale}|${row.item}`)).size).toBe(928);
    for (const locale of ["de-DE", "es-ES", "fr-FR", "pt-PT"]) {
      expect(decisions.filter((row) => row.locale === locale)).toHaveLength(232);
    }
    expect(decisions.every((row) => row.reason.length > 3)).toBe(true);
  });

  it("pins the reviewed distributions rather than using a quota", () => {
    const distribution = (locale: string) => [1, 2, 3, 4, 5].map(
      (level) => decisions.filter((row) => row.locale === locale && row.reviewed === level).length,
    );
    expect(distribution("de-DE")).toEqual([80, 85, 41, 20, 6]);
    expect(distribution("es-ES")).toEqual([15, 78, 79, 49, 11]);
    expect(distribution("fr-FR")).toEqual([55, 80, 51, 36, 10]);
    expect(distribution("pt-PT")).toEqual([79, 86, 40, 23, 4]);
  });

  it("fails closed on database drift and historical use", () => {
    expect(sql).toContain("bad_prior<>0");
    expect(sql).toContain("mapped<>928");
    expect(sql).toContain("duplicate_variants<>0");
    expect(sql).toContain("served<>0");
    expect(sql).toContain("unsafe_enrollments<>0");
    expect(sql).toContain("already_staged<>0");
  });

  it("atomically retires old level metadata before inserting identical successors", () => {
    const unlevel = sql.indexOf("set engine_level=null");
    const insert = sql.indexOf("insert into bc_editorial.voice_practice_items", unlevel);
    const retire = sql.indexOf("set is_active=false", insert);
    const activate = sql.indexOf("insert into public.bc_content_items", retire);
    expect(unlevel).toBeGreaterThan(0);
    expect(insert).toBeGreaterThan(unlevel);
    expect(retire).toBeGreaterThan(insert);
    expect(activate).toBeGreaterThan(retire);
  });

  it("copies content and scorer fields while changing only reviewed level metadata", () => {
    expect(sql).toMatch(/i\.prompt,i\.scorer_key,i\.scorer_version,i\.max_points,i\.answer_key/);
    expect(sql).toContain("n.content_hash<>o.content_hash");
    expect(sql).toContain("n.engine_level<>r.reviewed_level");
    expect(sql).toContain("n.prompt<>o.prompt");
    expect(sql).toContain("n.scorer_key<>o.scorer_key");
    expect(sql).toContain("n.scorer_version<>o.scorer_version");
    expect(sql).toContain("n.max_points<>o.max_points");
  });

  it("keeps the review claim precise and does not certify the source bank", () => {
    expect(sql).toContain("owner_authorized_ai_level_review_no_independent_native");
    expect(sql).toContain("AI-reviewed; not independently native-speaker certified");
    expect(sql).not.toMatch(/update\s+bc_editorial\.riddle_bank_items[\s\S]*difficulty_confirmed\s*=\s*true/i);
    expect(sql).toContain("confirmed<>0");
  });

  it("does not mutate programmes or enrollments", () => {
    expect(sql).not.toMatch(/(?:insert\s+into|update|delete\s+from)\s+public\.bc_programs/i);
    expect(sql).not.toMatch(/(?:insert\s+into|update|delete\s+from)\s+public\.bc_member_programs/i);
    expect(sql).toContain("programmes_changed<>0");
    expect(sql).toContain("enrollments_changed<>0");
  });

  it("verifies runtime eligibility, scoring sentinel, drift and final totals", () => {
    expect(sql).toContain("runtime_rows<>928");
    expect(sql).toContain("unknown_zero<>928");
    expect(sql).toContain("drift_rows<>0");
    expect(sql).toContain("total_active<>1160");
    expect(sql).toContain("bad_distribution<>0");
  });

  it("MUTATION — a missing decision cannot satisfy the pinned count", () => {
    const mutated = decisions.slice(1);
    expect(mutated).toHaveLength(927);
    expect(mutated.filter((row) => row.locale === decisions[0].locale)).toHaveLength(231);
  });

  it("MUTATION — a duplicate decision is detected by the composite identity", () => {
    const mutated = [...decisions, decisions[0]];
    expect(new Set(mutated.map((row) => `${row.locale}|${row.item}`)).size).not.toBe(mutated.length);
  });

  it("MUTATION — an out-of-range reviewed level cannot match the decision grammar", () => {
    const mutated = sql.replace(/('DE-001',1,)1,/, "$16,");
    const parsed = [...mutated.matchAll(/^ {2}\('(de-DE|es-ES|fr-FR|pt-PT)','([^']+)',([1-5]),([1-5]),'([^']+)'\)[,;]?$/gm)];
    expect(parsed).toHaveLength(927);
  });

});
