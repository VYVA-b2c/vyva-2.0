import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { brainCoachPrograms } from "../server/lib/brainCoach/programs/definitions.js";

const sql = readFileSync(new URL("./0157_bc_release_remember_later_pilot.sql", import.meta.url), "utf8");
const statements = sql.split("\n").filter((line) => !/^\s*--/.test(line)).join("\n");

describe("0157 — controlled Remember Later pilot release", () => {
  it("reviews the complete source-linked bank and releases four distinct rounds per level", () => {
    expect(statements).toContain("review did not classify all 400 distinct source-linked rounds");
    expect(statements).toContain("reviewed level distribution changed");
    expect(statements).toContain("ai_assisted_remember_later_review_2026-12-12");
    expect(statements).toContain("active release is not 20 distinct rounds / four per level");
  });

  it("validates filler and every event/time intention before release", () => {
    for (const signal of [
      "filler_stream", "matches_rule", "cue_position_index", "response_window_items",
      "target_delay_seconds", "tolerance_seconds",
    ]) expect(statements).toContain(signal);
  });

  it("keeps all four historical items reviewed and active", () => {
    expect(statements).toContain("a historically served Remember Later item failed review");
    expect(statements).toContain("controlled release does not retain every historically served item");
    expect(statements).toContain("a historically served Remember Later item was deactivated");
  });

  it("preserves existing Memory-area assignments and restricts the explicit pilot", () => {
    expect(statements).toContain("expected exactly two existing active Memory-area assignments");
    expect(statements).toContain("an existing Remember Later assignment was changed");
    expect(statements).toContain("pilot enrollment is not restricted to the approved synthetic profile");
    expect(statements).not.toMatch(/insert into public\.profiles/i);
  });

  it("keeps the runtime definition identical to the database program", () => {
    expect(brainCoachPrograms.find((program) => program.key === "touch_remember_later_pilot_v1")).toEqual({
      key: "touch_remember_later_pilot_v1",
      name: "Touch Remember Later Pilot v1",
      slots: [{ kind: "activity", activityKey: "remember_later" }],
      sessionsWeek: 3,
      sessionTarget: 12,
      minutes: 5,
      signatureActivityKey: "remember_later",
      needsScreen: true,
    });
  });

  it("is atomic and carries a Development rollback recipe", () => {
    expect(statements).toMatch(/^\s*begin;/im);
    expect(statements).toMatch(/^\s*commit;/im);
    expect(sql).toContain("Rollback (manual, Development only)");
  });
});
