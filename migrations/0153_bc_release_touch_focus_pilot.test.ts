import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { brainCoachPrograms } from "../server/lib/brainCoach/programs/definitions.js";

const sql = readFileSync(new URL("./0153_bc_release_touch_focus_pilot.sql", import.meta.url), "utf8");
const statements = sql.split("\n").filter((line) => !/^\s*--/.test(line)).join("\n");

describe("0153 — controlled Touch-focus pilot release", () => {
  it("selects four reviewed English-capable items per activity and level", () => {
    expect(statements).toContain("partition by c.activity_key,c.level");
    expect(statements).toContain("release_rank <= 4");
    expect(statements).toContain("controlled selection is not exactly 60 rows");
    expect(statements).toContain("controlled selection is not four rows per activity and level");
    expect(statements).toContain("c.language='en'");
    expect(statements).toContain("c.language is null");
  });

  it("closes every surplus and non-English row without changing other activities", () => {
    expect(statements).toContain("unreleased Focus bank is not exactly 2,740 closed rows");
    expect(statements).toMatch(/update public\.bc_content_items c[\s\S]*where c\.activity_key in \('number_trails','dual_task_walk','listen_closely'\)/i);
    expect(statements).not.toMatch(/update public\.bc_content_items(?! c)/i);
  });

  it("validates all three runtime payload contracts", () => {
    for (const signal of [
      "node_count", "count(distinct n->>'label')", "expected_answers", "symbol_stream",
      "match_indices", "target_event_times", "second_target_event_times", "response_window_ms",
      "runtime payload contract",
    ]) expect(statements).toContain(signal);
  });

  it("fails closed around unfinished steps and non-English dependencies", () => {
    expect(statements).toContain("an unfinished Focus step would be altered by the release");
    expect(statements).toContain("an active non-English enrollment depends on the Focus bank");
    expect(statements).toContain("existing area-program compatibility was not preserved");
  });

  it("creates one exact screen pilot for the approved synthetic profile", () => {
    expect(statements).toContain("touch_focus_pilot_v1");
    expect(statements).toContain("md5(id)='eee6b6e0031b687131f83fff325f0a4a'");
    expect(statements).not.toMatch(/insert into public\.profiles/i);
    expect(statements).toContain("pilot enrollment is not restricted to the approved synthetic profile");
  });

  it("hands the one-active-program synthetic member over from Touch Memory", () => {
    expect(statements).toContain("expected one active Touch Memory pilot enrollment to hand off");
    expect(statements).toContain("Touch Memory pilot has an open session and cannot be handed off");
    expect(statements).toMatch(/set state='closed',ended_at=now\(\)[\s\S]*program_key='touch_memory_pilot_v1'/i);
    expect(statements).toContain("Touch Memory pilot handoff was not completed");
  });

  it("keeps the runtime definition identical to the database program", () => {
    expect(brainCoachPrograms.find((program) => program.key === "touch_focus_pilot_v1")).toEqual({
      key: "touch_focus_pilot_v1",
      name: "Touch Focus Pilot v1",
      slots: [
        { kind: "activity", activityKey: "number_trails" },
        { kind: "activity", activityKey: "dual_task_walk" },
        { kind: "activity", activityKey: "listen_closely" },
      ],
      sessionsWeek: 3,
      sessionTarget: 12,
      minutes: 7,
      signatureActivityKey: "number_trails",
      needsScreen: true,
    });
  });

  it("is atomic and carries a rollback recipe", () => {
    expect(statements).toMatch(/^\s*begin;/im);
    expect(statements).toMatch(/^\s*commit;/im);
    expect(sql).toContain("Rollback (manual, Development only)");
  });
});
