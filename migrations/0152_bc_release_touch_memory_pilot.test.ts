import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { brainCoachPrograms } from "../server/lib/brainCoach/programs/definitions.js";

const sql = readFileSync(new URL("./0152_bc_release_touch_memory_pilot.sql", import.meta.url), "utf8");
const statements = sql.split("\n").filter((line) => !/^\s*--/.test(line)).join("\n");

const variants = [
  "memory_match-l1-foundation-animals-v1",
  "memory_match-l1-foundation-animals-v2",
  "memory_match-l1-foundation-animals-v3",
  "memory_match-l1-foundation-breakfast-v1",
  "word_recall-l1-v1", "word_recall-l1-v3", "word_recall-l1-v7", "word_recall-l1-v9",
  "sequence_memory-l1-v1", "sequence_memory-l1-v3", "sequence_memory-l1-v4", "sequence_memory-l1-v5",
];

describe("0152 — controlled Touch-memory pilot release", () => {
  it("adds a default-on area gate and makes only the three pilot activities explicit-slot-only", () => {
    expect(statements).toMatch(/area_slot_eligible boolean not null default true/i);
    expect(statements).toMatch(/set is_active=true,\s*area_slot_eligible=false\s*where key in \('memory_match','word_recall','sequence_memory'\)/i);
    expect(statements).toContain("activities are not active and explicit-slot-only");
  });

  it("releases exactly the 12 reviewed English level-1 variants", () => {
    // Precondition set, payload-validation set and the update set must stay
    // byte-for-byte aligned. A missing occurrence would let one phase drift.
    for (const id of variants) expect(statements.match(new RegExp(`'${id}'`, "g"))).toHaveLength(3);
    expect(statements).toContain("language='en'");
    expect(statements).toContain("level=1");
    expect(statements).toContain("release did not activate exactly 12 reviewed pilot items");
    expect(statements).toContain("the unreleased bank is not exactly 5,268 closed, unreviewed rows");
  });

  it("validates each game payload before release", () => {
    for (const signal of [
      "pair_items", "count(distinct p->>'id')", "words", "distractors",
      "sequence", "tiles", "runtime payload contract",
    ]) expect(statements).toContain(signal);
  });

  it("creates one explicit three-slot screen program and one hashed synthetic enrollment", () => {
    expect(statements).toContain("touch_memory_pilot_v1");
    for (const activity of ["memory_match", "word_recall", "sequence_memory"]) {
      expect(statements).toContain(`{"kind":"activity","activityKey":"${activity}"}`);
    }
    expect(statements).toContain("md5(id)='eee6b6e0031b687131f83fff325f0a4a'");
    expect(statements).not.toMatch(/insert into public\.profiles/i);
    expect(statements).toContain("pilot enrollment is not restricted to the approved synthetic profile");
  });

  it("keeps the runtime definition identical to the database program", () => {
    expect(brainCoachPrograms.find((program) => program.key === "touch_memory_pilot_v1")).toEqual({
      key: "touch_memory_pilot_v1",
      name: "Touch Memory Pilot v1",
      slots: [
        { kind: "activity", activityKey: "memory_match" },
        { kind: "activity", activityKey: "word_recall" },
        { kind: "activity", activityKey: "sequence_memory" },
      ],
      sessionsWeek: 3,
      sessionTarget: 12,
      minutes: 6,
      signatureActivityKey: "memory_match",
      needsScreen: true,
    });
  });

  it("fails closed if any other active program explicitly references the activities", () => {
    expect(statements).toContain("another active program explicitly references a pilot activity");
    expect(statements).toMatch(/p\.key <> 'touch_memory_pilot_v1'/);
  });

  it("is atomic and carries a rollback recipe", () => {
    expect(statements).toMatch(/^\s*begin;/im);
    expect(statements).toMatch(/^\s*commit;/im);
    expect(sql).toContain("Rollback (manual, Development only)");
  });
});
