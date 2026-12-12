import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { brainCoachPrograms } from "../server/lib/brainCoach/programs/definitions.js";

const sql = readFileSync(new URL("./0156_bc_release_face_name_pilot.sql", import.meta.url), "utf8");
const statements = sql.split("\n").filter((line) => !/^\s*--/.test(line)).join("\n");

describe("0156 — controlled Faces & Names pilot release", () => {
  it("classifies 200 valid English exercises and closes 1,000 other rows", () => {
    expect(statements).toContain("canonical Faces & Names bank is not exactly 40 valid exercises at each of five levels");
    expect(statements).toContain("expected exactly 1,000 localized, duplicate, or out-of-bound rows to close");
    expect(statements).toContain("partition by c.level,md5(c.payload::text)");
    expect(statements).toContain("ai_reviewed_face_name_noncanonical_closed_2026-12-12");
  });

  it("validates every served persona and level contract", () => {
    for (const signal of [
      "face_count", "recall_modes", "study_seconds", "repeats a persona",
      "missing, unnamed, or unrenderable persona", "ambiguous English names",
    ]) expect(statements).toContain(signal);
  });

  it("retains history in the canonical and active release sets", () => {
    expect(statements).toContain("historically served Faces & Names item was not retained as canonical");
    expect(statements).toContain("controlled release does not retain every historically served item");
    expect(statements).toContain("historically served Faces & Names item was deactivated");
  });

  it("preserves existing English assignments while restricting the new pilot", () => {
    expect(statements).toContain("expected exactly three existing active assignments");
    expect(statements).toContain("an existing Faces & Names assignment is not English-language");
    expect(statements).toContain("an existing Faces & Names assignment was changed");
    expect(statements).toContain("pilot enrollment is not restricted to the approved synthetic profile");
  });

  it("creates the exact one-activity pilot", () => {
    expect(brainCoachPrograms.find((program) => program.key === "touch_faces_pilot_v1")).toEqual({
      key: "touch_faces_pilot_v1",
      name: "Touch Faces & Names Pilot v1",
      slots: [{ kind: "activity", activityKey: "face_name_match" }],
      sessionsWeek: 3,
      sessionTarget: 12,
      minutes: 5,
      signatureActivityKey: "face_name_match",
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
