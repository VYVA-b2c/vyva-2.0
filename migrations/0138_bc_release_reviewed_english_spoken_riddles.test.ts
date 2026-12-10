import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  new URL("./0138_bc_release_reviewed_english_spoken_riddles.sql", import.meta.url),
  "utf8",
);

describe("reviewed English Spoken Riddles release", () => {
  it("pins the approved source set and leaves translations alone", () => {
    expect(sql).toContain("locale = 'en-GB'");
    expect(sql).toContain("version is distinct from '2026-12-03.1'");
    expect(sql).toContain("difficulty_confirmed is distinct from true");
    expect(sql).toContain("expected 232 approved-ready rows");
    expect(sql).toContain("locale <> 'en-GB' and difficulty_confirmed");
  });

  it("uses deterministic editorial identities and the accepted-phrase contract", () => {
    expect(sql).toContain("2026-12-10.1-riddles-en-reviewed");
    expect(sql).toContain("md5(concat_ws('|', 'spoken-riddles-editorial'");
    expect(sql).not.toMatch(/derives_from_source_id,\s*content_hash/i);
    expect(sql).not.toMatch(/derives_from_source_id,\s*item_family_id/i);
    expect(sql).toContain("'spoken_riddles', 'voice', level, prompt, 'accepted_phrase', 2, 1");
    expect(sql).toContain("jsonb_build_object('primary', primary_answer, 'accept', to_jsonb(accepted_answers))");
  });

  it("scores unknown answers as zero instead of creating an impossible review", () => {
    expect(sql).toContain("if i.activity_key = 'spoken_riddles' then return coalesce(points, 0)");
    expect(sql).toContain("'__vyva_unrecognised_answer__'");
    expect(sql).toContain("correct_rows<>232 or wrong_rows<>232");
  });

  it("releases reviewed pointers without changing programs or enrollments", () => {
    expect(sql).toContain("now(), 'owner_approval_2026-12-10'");
    expect(sql).toContain("set scoring_type = 'accepted_phrase', is_active = true");
    expect(sql).not.toMatch(/insert into public\.bc_programs/i);
    expect(sql).not.toMatch(/insert into public\.bc_member_programs/i);
    expect(sql).toContain("an active enrollment already references Spoken Riddles");
    expect(sql).toContain("drift_rows<>0");
  });

  it("fails closed over conflicting editorial or seed rows", () => {
    expect(sql).toContain("invalid_editorial<>0");
    expect(sql).toContain("i.answer_key is distinct from jsonb_build_object");
    expect(sql).toContain("source_cells->>'review_status'='approved'");
  });
});
