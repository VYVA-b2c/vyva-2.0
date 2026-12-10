import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  new URL("./0142_bc_release_translated_spoken_riddles.sql", import.meta.url),
  "utf8",
);

describe("translated Spoken Riddles release", () => {
  it("covers the four translated locales and nothing else", () => {
    expect(sql).toContain("array['de-DE','es-ES','fr-FR','pt-PT']");
    expect(sql).toContain("expected 928 source rows across four locales");
    // English is 0138's: this migration must not re-promote or re-stamp it.
    expect(sql).not.toMatch(/insert into bc_editorial\.voice_practice_items[\s\S]*?'en-GB'/i);
    // 0138's stamp must not be reused as a stamp. It is named in a comment
    // explaining why this migration uses a different one, so match the
    // stamping position rather than the bare string.
    expect(sql).not.toMatch(/now\(\)\s*,\s*'owner_approval_2026-12-10'/i);
  });

  it("does NOT claim level approval it does not have", () => {
    // The whole point: content is approved, levels are not. If a future edit
    // sets difficulty_confirmed or rewrites review_status, these fail.
    expect(sql).not.toMatch(/set\s+difficulty_confirmed\s*=\s*true/i);
    expect(sql).not.toMatch(/update\s+bc_editorial\.riddle_bank_items/i);
    expect(sql).toContain("owner_content_approval_levels_unreviewed_2026-12-10");
    expect(sql).toContain("locale = any(locales) and difficulty_confirmed");
    expect(sql).toContain("or confirmed <> 0");
  });

  it("records why the stored levels cannot be trusted", () => {
    expect(sql).toContain("round-robin 1-2-3-4-5 x9, machine-generated");
    expect(sql).toContain("sorted block 19/45/64/64/40, machine-generated");
    expect(sql).toContain("content approved by owner; levels not reviewed");
  });

  it("builds answer keys from the source columns, never literals", () => {
    expect(sql).toContain(
      "jsonb_build_object('primary', primary_answer, 'accept', to_jsonb(accept_with_primary))",
    );
    expect(sql).toContain("unnest(r.accepted_answers || r.primary_answer)");
    expect(sql).toContain("md5(concat_ws('|', 'spoken-riddles-editorial'");
    expect(sql).toContain("'spoken_riddles', 'voice', level, prompt,");
    expect(sql).toContain("'accepted_phrase', 2, 1,");
    // No literal answer payload may creep in.
    expect(sql).not.toMatch(/'primary'\s*,\s*'/i);
    expect(sql).not.toMatch(/'accept'\s*,\s*(?:array\s*\[|jsonb_build_array\s*\(\s*')/i);
  });

  it("folds in exactly the two broken Portuguese primaries, and proves it", () => {
    expect(sql).toContain("expected exactly 2 rows needing the primary folded in, found %");
    expect(sql).toContain("or accept_grew <> 2");
  });

  it("requires 0138 first and refuses to run twice", () => {
    expect(sql).toContain("apply 0138 first");
    expect(sql).toContain("a translated riddle set is already promoted");
    expect(sql).toContain("on conflict (id) do nothing");
    expect(sql).toContain("on conflict (key) do nothing");
    expect(sql).toContain("on conflict (version, seed_code) do nothing");
  });

  it("creates voice-capable programmes and enrolls nobody", () => {
    expect(sql).toContain("insert into public.bc_programs");
    expect(sql).not.toMatch(/insert into public\.bc_member_programs/i);
    // needs_screen must be false or the voice start query skips the programme.
    expect(sql).toContain("en.sessions_week, en.minutes, false, true");
    // Riddles unpinned so the ladder reaches all five levels; the other two
    // pinned to level 1, matching voice_practice_en_v1.
    expect(sql).toContain(
      "jsonb_build_object('kind','activity','activityKey','spoken_riddles','deliveryMode','voice')",
    );
    expect(sql).toContain("'activityKey','reverse_digits','deliveryMode','voice','level',1");
    expect(sql).toContain("or programmes <> 4");
  });

  it("verifies the release and fails closed", () => {
    expect(sql).toContain("editorial_rows <> 928");
    expect(sql).toContain("pointer_rows <> 928");
    expect(sql).toContain("correct_rows <> 928");
    expect(sql).toContain("wrong_rows <> 928");
    expect(sql).toContain("drift_rows <> 0");
    expect(sql).toContain("0142: verification failed");
  });
});
