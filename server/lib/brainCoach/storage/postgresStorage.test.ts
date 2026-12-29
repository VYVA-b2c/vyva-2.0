import { describe, expect, it, vi } from "vitest";
import type { Pool } from "pg";
import { PostgresBrainCoachStorage } from "./postgresStorage.js";

describe("PostgresBrainCoachStorage.recordSessionStep", () => {
  it("records server-derived elapsed time atomically with the first completion", async () => {
    const query = vi.fn().mockResolvedValue({
      rows: [{
        id: "step-1",
        session_id: "session-1",
        step_index: 0,
        activity_key: "number_trails",
        area: "focus",
        level: 1,
        content_item_id: "content-1",
        content_version: "v1",
        raw_response: { taps: [0, 1] },
        accuracy_pct: 100,
        score: 100,
        completed: true,
        created_at: new Date("2026-12-13T09:00:00Z"),
        duration_seconds: 12,
      }],
    });
    const storage = new PostgresBrainCoachStorage({ query } as unknown as Pool);

    const result = await storage.recordSessionStep({
      sessionId: "session-1",
      stepIndex: 0,
      rawResponse: { taps: [0, 1] },
      accuracyPct: 100,
      score: 100,
    });

    expect(result.newlyCompleted).toBe(true);
    expect(query).toHaveBeenCalledOnce();
    const [sql, params] = query.mock.calls[0]!;
    expect(sql).toContain("duration_seconds=greatest(0,floor(extract(epoch from (clock_timestamp()-created_at)))::integer)");
    expect(sql).toContain("completed=false");
    expect(params).toEqual([
      "session-1",
      0,
      JSON.stringify({ taps: [0, 1] }),
      100,
      100,
    ]);
  });
});
