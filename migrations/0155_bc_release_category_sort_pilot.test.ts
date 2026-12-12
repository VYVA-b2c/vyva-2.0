import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { brainCoachPrograms } from "../server/lib/brainCoach/programs/definitions.js";

const sql = readFileSync(new URL("./0155_bc_release_category_sort_pilot.sql", import.meta.url), "utf8");
const statements = sql.split("\n").filter((line) => !/^\s*--/.test(line)).join("\n");

describe("0155 — controlled Category Sort pilot release", () => {
  it("classifies 200 canonical exercises and closes 1,000 copies", () => {
    expect(statements).toContain("canonical bank is not exactly 40 distinct exercises at each of five levels");
    expect(statements).toContain("expected exactly 1,000 duplicate/localised copies");
    expect(statements).toContain("partition by c.level,md5(c.payload::text)");
    expect(statements).toContain("ai_reviewed_category_sort_duplicate_closed_2026-12-12");
  });

  it("validates the full runtime and server-scoring contract", () => {
    for (const signal of [
      "card_count", "jsonb_array_length(c.payload->'rules')<>3", "switch_after", "semantic_group_value", "categories",
      "missing or inactive card", "server-scoring attribute", "semantic_class",
    ]) expect(statements).toContain(signal);
  });

  it("releases four distinct English exercises at every level", () => {
    expect(statements).toContain("controlled release is not four distinct exercises per level");
    expect(statements).toContain("active release is not 20 distinct exercises / four per level");
    expect(statements).toContain("active Category Sort release is not English-only");
  });

  it("fails closed around history, dependencies and the current pilot", () => {
    expect(statements).toContain("already has session history");
    expect(statements).toContain("an active Thinking enrollment already depends on Category Sort");
    expect(statements).toContain("Touch Focus pilot has an open session");
  });

  it("creates the exact runtime program for only the synthetic profile", () => {
    expect(brainCoachPrograms.find((program) => program.key === "touch_thinking_pilot_v1")).toEqual({
      key: "touch_thinking_pilot_v1",
      name: "Touch Thinking Pilot v1",
      slots: [{ kind: "activity", activityKey: "category_sort" }],
      sessionsWeek: 3,
      sessionTarget: 12,
      minutes: 5,
      signatureActivityKey: "category_sort",
      needsScreen: true,
    });
    expect(statements).toContain("md5(id)='eee6b6e0031b687131f83fff325f0a4a'");
    expect(statements).not.toMatch(/insert into public\.profiles/i);
  });

  it("is atomic and carries a Development rollback recipe", () => {
    expect(statements).toMatch(/^\s*begin;/im);
    expect(statements).toMatch(/^\s*commit;/im);
    expect(sql).toContain("Rollback (manual, Development only)");
  });
});
