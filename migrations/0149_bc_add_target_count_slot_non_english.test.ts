import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  new URL("./0149_bc_add_target_count_slot_non_english.sql", import.meta.url),
  "utf8",
);

// Assertions about what RUNS must read the statements, not the prose. 0144's
// first "adds no grant" check matched its own comment saying so; same trap.
const statements = sql
  .split("\n")
  .filter((line) => !/^\s*--/.test(line))
  .join("\n");

describe("0149 — target_count slot for the non-English voice programmes", () => {
  it("touches only the four non-English programmes", () => {
    const update = statements.match(/update\s+public\.bc_programs[\s\S]*?;/i)?.[0];
    expect(update).toBeDefined();
    for (const lang of ["de", "es", "fr", "pt"]) {
      expect(update).toContain(`voice_practice_${lang}_v1`);
    }
    // English must not appear in the update's key list.
    expect(update).not.toContain("voice_practice_en_v1");
    expect(update).toMatch(/and\s+is_active/i);
  });

  it("changes nothing but the slots column", () => {
    // A programme edit that also moved is_active, minutes or session_target
    // would be a behaviour change wearing a slot insert.
    const update = statements.match(/update\s+public\.bc_programs[\s\S]*?;/i)?.[0] ?? "";
    const assignments = update.match(/set\s+([\s\S]*?)\s+where/i)?.[1] ?? "";
    expect(assignments).toMatch(/^\s*slots\s*=/);
    expect(assignments).not.toMatch(/is_active\s*=/);
    expect(assignments).not.toMatch(/session_target\s*=/);
    expect(assignments).not.toMatch(/sessions_week\s*=/);
    expect(assignments).not.toMatch(/minutes\s*=/);
  });

  it("creates no enrollment machinery and no v2 programmes", () => {
    // There are no live members, so the decision was to edit in place. A v2
    // programme or an enrollment table here would be scope the task excluded.
    expect(statements).not.toMatch(/create\s+table/i);
    expect(statements).not.toMatch(/_v2/);
    expect(statements).not.toMatch(/bc_program_enrollments|enrollment/i);
    expect(statements).not.toMatch(/insert\s+into\s+public\.bc_programs/i);
    expect(statements).not.toMatch(/delete\s+from/i);
    expect(statements).not.toMatch(/drop\s+/i);
  });

  it("touches no content, activities or session rows", () => {
    expect(statements).not.toMatch(/update\s+public\.bc_content_items/i);
    expect(statements).not.toMatch(/update\s+public\.bc_activities/i);
    expect(statements).not.toMatch(/update\s+bc_editorial\./i);
    expect(statements).not.toMatch(/bc_session_steps\s*(set|values)/i);
  });

  it("inserts at position 2 so the order matches English", () => {
    // jsonb_insert at '{1}' is after reverse_digits. Inserting elsewhere would
    // give a different session order from the English programme.
    expect(statements).toMatch(/jsonb_insert\(\s*\n?\s*slots,\s*\n?\s*'\{1\}'/);
  });

  it("builds the slot with the same shape English uses", () => {
    expect(statements).toMatch(/'activityKey',\s*'target_count'/);
    expect(statements).toMatch(/'level',\s*1/);
    expect(statements).toMatch(/'deliveryMode',\s*'voice'/);
    expect(statements).toMatch(/'kind',\s*'activity'/);
  });

  it("requires the expected existing slot shape before inserting", () => {
    // If someone has already edited these programmes, inserting at position 2
    // of an unknown layout is worse than failing.
    expect(statements).toMatch(/has % slots, expected 3/);
    expect(statements).toMatch(/slot order is not reverse_digits/);
    expect(statements).toMatch(/is missing or inactive/);
  });

  it("refuses to add a second target_count slot", () => {
    expect(statements).toMatch(/already holds a target_count slot/);
    // The guard must precede the update, or it guards nothing.
    const guard = statements.indexOf("already holds a target_count slot");
    const update = statements.search(/update\s+public\.bc_programs/i);
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(update);
  });

  it("requires Voice-reader-eligible level-1 content in each language", () => {
    // The slot pins level 1 and voiceSessions.ts honours that pin, so content
    // at another level would leave the slot stranded. Eligibility is the
    // reader's own join, not merely an active pointer.
    expect(statements).toMatch(/v\.engine_level\s*=\s*c\.level/i);
    expect(statements).toMatch(/c\.level\s*=\s*1/);
    expect(statements).toMatch(/\bc\.is_active\b/i);
    expect(statements).toMatch(/c\.language\s*=\s*lang/i);
    expect(statements).toMatch(/Pinning this slot would strand it/);
  });

  it("verifies each programme ends with exactly four slots", () => {
    expect(statements).toMatch(/has % slots, expected exactly 4/);
    expect(statements).toMatch(/jsonb_array_length\(s\)\s*<>\s*4/);
  });

  it("verifies exactly one target_count slot per programme and five in total", () => {
    expect(statements).toMatch(/holds % target_count slots, expected exactly 1/);
    // en's existing slot plus the four new ones. A count of 4 or 6 means the
    // update hit the wrong set of programmes.
    expect(statements).toMatch(/expected 5 \(en plus four non-English\)/);
  });

  it("verifies the level pin and delivery mode survived the insert", () => {
    expect(statements).toMatch(/is not pinned to level 1/);
    expect(statements).toMatch(/deliveryMode is not voice/);
    expect(statements).toMatch(/kind is not activity/);
  });

  it("verifies English was left alone", () => {
    expect(statements).toMatch(/voice_practice_en_v1 changed; it must be left exactly as it was/);
  });

  it("does not touch the unpinned riddle slots", () => {
    // Pinning those to level 1 would strand 161 of each locale's 232 items.
    expect(statements).not.toMatch(/'activityKey',\s*'spoken_riddles'/);
  });

  it("runs in one transaction", () => {
    expect(statements).toMatch(/^\s*begin;/im);
    expect(statements).toMatch(/^\s*commit;/im);
  });
});
