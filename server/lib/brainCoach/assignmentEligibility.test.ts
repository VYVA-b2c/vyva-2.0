import { describe, expect, it } from "vitest";
import {
  BRAIN_COACH_ASSIGNMENT_INVENTORY_SQL,
  loadBrainCoachAssignmentInventory,
  unavailableBrainCoachAssignmentPreview,
} from "./assignmentEligibility.js";
import { b2cPreferencesToAssignmentIntent } from "../brainCoachAssignmentAdapter.js";

describe("Brain Coach assignment eligibility", () => {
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
              active: true,
              released: true,
            },
          ],
        };
      },
    };

    const inventory = await loadBrainCoachAssignmentInventory(pool as never);
    expect(inventory).toEqual([
      expect.objectContaining({ activityKey: "memory_match", mode: "touch", language: "*", releasedContentCount: 3 }),
      expect.objectContaining({ activityKey: "reverse_digits", mode: "voice", language: "en-GB", releasedContentCount: 2 }),
    ]);
    expect(calls).toEqual([{ sql: BRAIN_COACH_ASSIGNMENT_INVENTORY_SQL, params: undefined }]);
  });

  it("keeps Voice behind its editorial pointer and scorer gates", () => {
    expect(BRAIN_COACH_ASSIGNMENT_INVENTORY_SQL).toContain("a.key in ('face_name_match', 'number_trails')");
    expect(BRAIN_COACH_ASSIGNMENT_INVENTORY_SQL).toContain("i.id::text = c.payload->>'editorial_item_id'");
    expect(BRAIN_COACH_ASSIGNMENT_INVENTORY_SQL).toContain("i.version = c.content_version");
    expect(BRAIN_COACH_ASSIGNMENT_INVENTORY_SQL).toContain("i.engine_level = c.level");
    expect(BRAIN_COACH_ASSIGNMENT_INVENTORY_SQL).toContain("i.delivery_mode = 'voice'");
    expect(BRAIN_COACH_ASSIGNMENT_INVENTORY_SQL).toContain("a.key in ('reverse_digits', 'immediate_story_recall')");
    expect(BRAIN_COACH_ASSIGNMENT_INVENTORY_SQL).toContain("i.scorer_version = 3");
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
