import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(new URL("./0140_bc_add_numeric_voice_scorer.sql", import.meta.url), "utf8");

describe("numeric voice scorer contract", () => {
  it("admits only the two numeric activities with bounded integer keys", () => {
    expect(sql).toContain("array['number_sequence','remaining_items']");
    expect(sql).toContain("scorer_key = 'numeric_match'");
    expect(sql).toContain("scorer_version = 2");
    expect(sql).toContain("between 0 and 1000");
  });

  it("scores digits and one spoken number without storing member input", () => {
    expect(sql).toContain("score_numeric_match_key");
    expect(sql).toContain("bc_editorial.spoken_number(token, item_locale)");
    expect(sql).toContain("array_length(said, 1) <> 1");
    expect(sql).not.toMatch(/insert into public\.bc_/i);
    expect(sql).not.toMatch(/insert into bc_editorial\.voice_practice_items/i);
  });

  it("proves correct, incorrect, ambiguous and blank behavior", () => {
    expect(sql).toContain("'en-GB', 'seven') is distinct from 1");
    expect(sql).toContain("'en-GB', '8') is distinct from 0");
    expect(sql).toContain("'en-GB', 'seven or eight') is not null");
    expect(sql).toContain("0140: numeric scorer self-test failed");
  });
});
