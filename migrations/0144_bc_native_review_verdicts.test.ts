import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  new URL("./0144_bc_native_review_verdicts.sql", import.meta.url),
  "utf8",
);

// This file is mostly prose, and the first version of the "adds no grant"
// assertion below matched the sentence "This migration adds no grant" in a
// comment — a check that read the documentation instead of the code, and would
// have gone green on a file that granted away the wall as long as it also
// claimed not to. Assertions about what RUNS use this.
const statements = sql
  .split("\n")
  .filter((line) => !/^\s*--/.test(line))
  .join("\n");

describe("0144 — native review verdicts", () => {
  it("pins the content_hash as reviewed, rather than only the item id", () => {
    // The whole design rests on this. An approval attached to an id alone
    // would survive a rewrite of the sentence the reviewer actually read.
    expect(sql).toMatch(/reviewed_hash\s+text\s+not\s+null/i);
    expect(sql).toMatch(
      /references\s+bc_editorial\.voice_practice_items\s*\(\s*id\s*\)/i,
    );
  });

  it("only honours an approval while the reviewed wording is the current wording", () => {
    // The equality join is the lapse mechanism: edit the item, content_hash
    // recomputes, the verdict no longer matches, natively_approved goes false.
    expect(sql).toMatch(/v\.reviewed_hash\s*=\s*i\.content_hash/i);
    // And the inequality join is what makes a lapsed approval visible rather
    // than merely absent.
    expect(sql).toMatch(/v\.reviewed_hash\s*<>\s*i\.content_hash/i);
    expect(sql).toMatch(/lapsed_approvals/i);
  });

  it("refuses to run unless content_hash is still a generated column", () => {
    // If someone turns content_hash into an ordinary column, approvals stop
    // lapsing silently. The migration fails closed instead.
    expect(sql).toMatch(/is_generated\s*=\s*'ALWAYS'/i);
    expect(sql).toMatch(
      /raise exception[^;]*content_hash must be a generated column/i,
    );
  });

  it("records who reviewed, what they decided, and in their own words", () => {
    expect(sql).toMatch(/reviewer\s+text\s+not\s+null/i);
    expect(sql).toMatch(
      /verdict\s+text\s+not\s+null\s+check\s*\(\s*verdict\s+in\s*\(\s*'approved'\s*,\s*'needs_change'\s*,\s*'rejected'\s*\)\s*\)/i,
    );
    expect(sql).toMatch(/\bnote\s+text/i);
    expect(sql).toMatch(/\bbatch\s+text/i);
  });

  it("takes one verdict per reviewer per wording", () => {
    expect(sql).toMatch(
      /unique\s*\(\s*editorial_item_id\s*,\s*reviewed_hash\s*,\s*reviewer\s*\)/i,
    );
  });

  it("does not keep a second copy of the item's locale", () => {
    // A duplicated locale is a second thing to disagree, which is the mistake
    // this project has paid for more than once. The view joins for it.
    expect(statements).not.toMatch(/^\s*locale\s+text\s+not\s+null/im);
    expect(sql).toMatch(/i\.locale/);
  });

  it("adds no grant, so reviewer notes stay behind the bc_editorial wall", () => {
    // Notes quote the prompt they are about, and may quote the answer.
    expect(statements).not.toMatch(/\bgrant\b/i);
  });

  it("claims no review that has not happened", () => {
    expect(sql).toMatch(
      /raise exception[^;]*nothing is natively approved yet/i,
    );
    expect(sql).toMatch(/raise exception[^;]*expected no verdicts yet/i);
  });

  it("asserts the view stays one row per item", () => {
    // Two reviewers agreeing must not multiply an item into two rows, or a
    // per-locale count would quietly double.
    expect(sql).toMatch(/not one row per item/i);
  });

  it("does not claim to gate any release", () => {
    // It records verdicts. Acting on them is a separate change and a content
    // decision, and the file says so rather than implying coverage it lacks.
    expect(sql).toMatch(/WHAT THIS MIGRATION DOES NOT DO/);
    expect(statements).not.toMatch(/update\s+public\.bc_content_items/i);
    expect(statements).not.toMatch(/insert\s+into\s+public\.bc_content_items/i);
  });

  it("carries no prompt or answer content", () => {
    expect(statements).not.toMatch(/answer_key\s*->/);
    expect(statements).not.toMatch(/jsonb_build_object/);
  });
});
