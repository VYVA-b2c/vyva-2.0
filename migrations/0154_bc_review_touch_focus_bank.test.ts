import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(new URL("./0154_bc_review_touch_focus_bank.sql", import.meta.url), "utf8");
const statements = sql.split("\n").filter((line) => !/^\s*--/.test(line)).join("\n");

describe("0154 — full Touch Focus bank review", () => {
  it("classifies the whole bank as 1,000 canonical and 1,800 exact-copy rows", () => {
    expect(statements).toContain("expected 1,000 canonical exercises");
    expect(statements).toContain("canonical activity counts are not 200/400/400");
    expect(statements).toContain("expected exactly 1,800 exact-copy rows");
    expect(statements).toContain("partition by c.activity_key,c.level,md5(c.payload::text)");
  });

  it("reviews every canonical runtime contract and measured difficulty boundary", () => {
    for (const signal of [
      "node_count", "count(distinct n->>'label')", "< 0.18", "expected_answers",
      "symbol_stream", "match_indices", "c.level+3", "target_event_times",
      "second_target_event_times", "response_window_ms", "fail full-bank review",
    ]) expect(statements).toContain(signal);
  });

  it("repairs the active set to four distinct payloads per group", () => {
    expect(statements).toContain("repaired release is not exactly 60 rows");
    expect(statements).toContain("count(distinct k.payload_hash)<>4");
    expect(statements).toContain("active release is not 60 distinct payloads");
  });

  it("keeps all duplicate copies closed and does not widen languages", () => {
    expect(statements).toContain("ai_reviewed_exact_duplicate_closed_2026-12-12");
    expect(statements).toContain("duplicate-closed stamp count is not 1,800");
    expect(statements).toContain("review widened the active language boundary");
  });

  it("gives every active Listen Closely level all three modes", () => {
    expect(statements).toContain("partition by k.level,c.payload->>'mode'");
    expect(statements).toContain("count(distinct payload->>'mode')<>3");
  });

  it("is atomic and refuses to disturb live sessions or enrollment", () => {
    expect(statements).toMatch(/^\s*begin;/im);
    expect(statements).toMatch(/^\s*commit;/im);
    expect(statements).toContain("an unfinished Focus step prevents bank reconciliation");
    expect(statements).toContain("controlled pilot enrollment changed during review");
  });
});
