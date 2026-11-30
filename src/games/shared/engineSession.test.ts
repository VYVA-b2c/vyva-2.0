import { describe, expect, it } from "vitest";
import { isEnginePath, newClientResultId, trace } from "./engineSession";

describe("isEnginePath", () => {
  it("is off unless explicitly opted in", () => {
    expect(isEnginePath("")).toBe(false);
    expect(isEnginePath("?engine=0")).toBe(false);
    expect(isEnginePath("?engine=true")).toBe(false);
    expect(isEnginePath("?other=1")).toBe(false);
  });

  it("is on for engine=1", () => {
    expect(isEnginePath("?engine=1")).toBe(true);
    expect(isEnginePath("?lang=es&engine=1")).toBe(true);
  });
});

describe("newClientResultId", () => {
  it("is unique per attempt, so a retry resumes rather than duplicating", () => {
    const ids = new Set(Array.from({ length: 50 }, () => newClientResultId("memory_and_focus")));
    expect(ids.size).toBe(50);
    expect([...ids][0]!.startsWith("memory_and_focus-")).toBe(true);
  });
});

describe("trace builders", () => {
  it("number_trails sends labels in order and nothing else", () => {
    expect(trace.numberTrails([1, 2, 3], 24000)).toEqual({
      taps: ["1", "2", "3"], completion_time_ms: 24000,
    });
    expect(trace.numberTrails(["1"])).toEqual({ taps: ["1"] });
  });

  it("face_name_match sends the prompt name, not a verdict", () => {
    expect(trace.faceNameMatch([{ promptName: "Diego", chosenPersonaId: "p0" }])).toEqual({
      picks: [{ prompt_name: "Diego", chosen_persona_id: "p0" }],
    });
  });

  it("remember_later carries both kinds of intention fire", () => {
    expect(trace.rememberLater({
      ongoingTaps: [0, 2],
      fires: [{ intentionIndex: 0, atSeconds: 43 }, { intentionIndex: 1, atFillerIndex: 12 }],
    })).toEqual({
      ongoing_taps: [0, 2],
      intention_fires: [
        { intention_index: 0, at_seconds: 43 },
        { intention_index: 1, at_filler_index: 12 },
      ],
    });
  });

  it("listen_closely sends counts or taps, not both by default", () => {
    expect(trace.listenClosely({ counts: { drip: 3 } })).toEqual({ counts: { drip: 3 } });
    expect(trace.listenClosely({ tapsMs: [2100] })).toEqual({ taps_ms: [2100] });
  });

  it("no builder emits anything accuracy-shaped", () => {
    const built: Record<string, unknown>[] = [
      trace.numberTrails([1], 100),
      trace.faceNameMatch([{ promptName: "a", chosenPersonaId: "b" }]),
      trace.rememberLater({ ongoingTaps: [], fires: [] }),
      trace.dualTaskWalk([93], [2]),
      trace.listenClosely({ counts: { drip: 1 } }),
    ];
    const banned = /accuracy|score|correct|total|attempts|hits|misses/i;
    for (const payload of built) {
      for (const key of Object.keys(payload)) {
        expect(banned.test(key), `${key} looks like a self-reported result`).toBe(false);
      }
    }
  });
});
