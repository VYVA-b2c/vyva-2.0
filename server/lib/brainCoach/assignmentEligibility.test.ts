import { describe, expect, it } from "vitest";
import {
  BRAIN_COACH_ASSIGNMENT_INVENTORY_SQL,
  brainCoachVoicePilotContentIds,
  loadBrainCoachAssignmentInventory,
  unavailableBrainCoachAssignmentPreview,
} from "./assignmentEligibility.js";
import { b2cPreferencesToAssignmentIntent } from "../brainCoachAssignmentAdapter.js";

describe("Brain Coach assignment eligibility", () => {
  const voiceContentIds = [
    "11111111-1111-4111-8111-111111111111",
    "22222222-2222-4222-8222-222222222222",
  ];

  it("loads only the server-side release inventory shape", async () => {
    const calls: Array<{ sql: string; params?: unknown[] }> = [];
    const pool = {
      query: async (sql: string, params?: unknown[]) => {
        calls.push({ sql, params });
        return {
          rows: [
            {
              activity_key: "memory_match",
              content_version: "v1",
              area: "memory",
              mode: "touch",
              language: "*",
              level: 1,
              released_content_count: "3",
              active: true,
              released: true,
            },
            {
              activity_key: "reverse_digits",
              content_version: "editorial-v1",
              area: "memory",
              mode: "voice",
              language: "en-GB",
              level: 1,
              released_content_count: 2,
              released_content_item_ids: voiceContentIds,
              active: true,
              released: true,
            },
          ],
        };
      },
    };

    const inventory = await loadBrainCoachAssignmentInventory(pool as never, {
      VYVA_BRAIN_COACH_VOICE_PILOT_CONTENT_IDS: voiceContentIds.join(","),
    } as NodeJS.ProcessEnv);
    expect(inventory).toEqual([
      expect.objectContaining({ activityKey: "memory_match", mode: "touch", language: "*", releasedContentCount: 3 }),
      expect.objectContaining({
        activityKey: "reverse_digits",
        mode: "voice",
        language: "en-GB",
        releasedContentCount: 2,
        releasedContentItemIds: voiceContentIds,
      }),
    ]);
    expect(calls).toEqual([{ sql: BRAIN_COACH_ASSIGNMENT_INVENTORY_SQL, params: [voiceContentIds] }]);
  });

  it("keeps Voice behind its editorial pointer and scorer gates", () => {
    expect(BRAIN_COACH_ASSIGNMENT_INVENTORY_SQL).toContain("a.key in ('face_name_match', 'number_trails')");
    expect(BRAIN_COACH_ASSIGNMENT_INVENTORY_SQL).toContain("i.id::text = c.payload->>'editorial_item_id'");
    expect(BRAIN_COACH_ASSIGNMENT_INVENTORY_SQL).toContain("i.version = c.content_version");
    expect(BRAIN_COACH_ASSIGNMENT_INVENTORY_SQL).toContain("i.engine_level = c.level");
    expect(BRAIN_COACH_ASSIGNMENT_INVENTORY_SQL).toContain("i.delivery_mode = 'voice'");
    expect(BRAIN_COACH_ASSIGNMENT_INVENTORY_SQL).toContain("a.key in ('reverse_digits', 'immediate_story_recall')");
    expect(BRAIN_COACH_ASSIGNMENT_INVENTORY_SQL).toContain("c.id = any($1::uuid[])");
    expect(BRAIN_COACH_ASSIGNMENT_INVENTORY_SQL).toContain("i.scorer_version = 3");
  });

  it("fails closed when the Voice pilot allowlist is absent and rejects malformed ids", () => {
    expect(brainCoachVoicePilotContentIds({} as NodeJS.ProcessEnv)).toEqual([]);
    expect(() => brainCoachVoicePilotContentIds({
      VYVA_BRAIN_COACH_VOICE_PILOT_CONTENT_IDS: "not-a-uuid",
    } as NodeJS.ProcessEnv)).toThrow("allowlist is invalid");
  });

  it("returns an explicit Red result when inventory cannot be checked", () => {
    const intent = b2cPreferencesToAssignmentIntent({ preferences: {} });
    expect(unavailableBrainCoachAssignmentPreview(intent)).toMatchObject({
      status: "red",
      modes: {},
      issues: [{ severity: "blocker", code: "inventory_unavailable" }],
    });
  });
});
