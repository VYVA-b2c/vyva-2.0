import type { Pool } from "pg";
import { describe, expect, it } from "vitest";
import {
  compileBrainCoachAssignment,
  themePrioritiesForGoal,
  type BrainCoachAssignmentIntent,
  type BrainCoachEligibleActivity,
} from "../../../shared/brainCoachAssignment.js";
import {
  activateBrainCoachAssignment,
  BrainCoachAssignmentVersionError,
  buildBrainCoachAssignmentPrograms,
  listBrainCoachAssignmentVersions,
  rollbackBrainCoachAssignment,
} from "./assignmentVersions.js";

const ASSIGNMENT_ID = "00000000-0000-4000-8000-000000000123";
const NOW = new Date("2026-12-07T10:00:00.000Z");

function intent(): BrainCoachAssignmentIntent {
  return {
    schemaVersion: 1,
    taxonomyVersion: "2026-12-07",
    goal: "general_stimulation",
    themePriorities: themePrioritiesForGoal("general_stimulation"),
    language: "en-GB",
    modePolicy: "touch",
    preferredMode: "touch",
    fallbackMode: null,
    cadence: { sessionsPerWeek: 3, preferredTime: "morning", timezone: "Europe/Madrid" },
    session: { targetMinutes: 10, maxActivities: 2 },
    excludedActivityKeys: [],
    interaction: { pace: "normal", communicationStyle: "standard", variety: "variety" },
    difficulty: {
      touch: {
        startingLevel: 1,
        minimumLevel: 1,
        maximumLevel: 5,
        adaptation: "automatic",
        guidance: "balanced",
        paused: false,
      },
    },
    paused: false,
  };
}

const inventory: BrainCoachEligibleActivity[] = [
  {
    activityKey: "memory_match",
    contentVersion: "v1",
    area: "memory",
    mode: "touch",
    language: "*",
    level: 1,
    releasedContentCount: 10,
    active: true,
    released: true,
  },
  {
    activityKey: "listen_closely",
    contentVersion: "v2",
    area: "focus",
    mode: "touch",
    language: "en",
    level: 1,
    releasedContentCount: 8,
    active: true,
    released: true,
  },
];

function inventoryRows() {
  return inventory.map((entry) => ({
    activity_key: entry.activityKey,
    content_version: entry.contentVersion,
    area: entry.area,
    mode: entry.mode,
    language: entry.language,
    level: entry.level,
    released_content_count: entry.releasedContentCount,
    released_content_item_ids: entry.releasedContentItemIds,
    active: entry.active,
    released: entry.released,
  }));
}

function fakePool(historyRows: Array<Record<string, unknown>> = []) {
  const calls: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      calls.push({ sql, params });
      if (sql.includes("with touch_inventory")) return { rows: inventoryRows() };
      if (sql.includes("distinct on (mp.program_key)")) return { rows: historyRows };
      if (sql.includes("where key=any($1::text[])")) {
        const keys = new Set((params?.[0] as string[] | undefined) ?? []);
        return { rows: historyRows.filter((row) => keys.has(String(row.program_key))).map((row) => ({ key: row.program_key, slots: row.slots })) };
      }
      return { rows: [] };
    },
    release: () => undefined,
  };
  return {
    calls,
    pool: { connect: async () => client } as unknown as Pool,
  };
}

describe("Brain Coach assignment versions", () => {
  it("encodes exact released activity, level, version and assignment metadata", () => {
    const preview = compileBrainCoachAssignment(intent(), inventory);
    const programs = buildBrainCoachAssignmentPrograms({
      assignmentId: ASSIGNMENT_ID,
      version: 1,
      createdAt: NOW.toISOString(),
      preview,
    });

    expect(programs).toHaveLength(1);
    expect(programs[0]).toMatchObject({
      key: "bca_1_00000000000040008000000000000123_t",
      mode: "touch",
      sessionsWeek: 3,
      minutes: 10,
      needsScreen: true,
      slots: expect.arrayContaining([
        expect.objectContaining({
          kind: "activity",
          level: 1,
          contentVersion: "v1",
          deliveryMode: "screen",
          assignment: expect.objectContaining({ id: ASSIGNMENT_ID, version: 1, mode: "touch" }),
        }),
      ]),
    });
  });

  it("activates by inserting immutable programs and new enrollments in one transaction", async () => {
    const { pool, calls } = fakePool();
    const result = await activateBrainCoachAssignment(pool, {
      profileId: "member-1",
      actorUserId: "member-1",
      intent: intent(),
      assignmentId: ASSIGNMENT_ID,
      now: NOW,
    });

    expect(result.assignment).toMatchObject({ assignmentId: ASSIGNMENT_ID, version: 1, state: "active" });
    expect(calls.some((call) => call.sql.includes("insert into public.bc_programs"))).toBe(true);
    const closed = calls.find((call) => call.sql.includes("set state='closed'"));
    expect(closed?.sql).not.toContain("left(program_key");
    expect(closed?.params).toEqual(["member-1"]);
    expect(calls.some((call) => call.sql.includes("insert into public.bc_member_programs"))).toBe(true);
    expect(calls.at(-1)?.sql).toBe("commit");
  });

  it("keeps the existing active version when a new draft is Red", async () => {
    const calls: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        calls.push({ sql, params });
        if (sql.includes("with touch_inventory")) return { rows: [] };
        return { rows: [] };
      },
      release: () => undefined,
    };
    const pool = { connect: async () => client } as unknown as Pool;

    await expect(activateBrainCoachAssignment(pool, {
      profileId: "member-1",
      actorUserId: "member-1",
      intent: intent(),
    })).rejects.toBeInstanceOf(BrainCoachAssignmentVersionError);

    expect(calls.some((call) => call.sql.includes("insert into public.bc_programs"))).toBe(false);
    expect(calls.some((call) => call.sql.includes("set state='closed'"))).toBe(false);
    expect(calls.at(-1)?.sql).toBe("rollback");
  });

  it("rolls back by creating a fresh enrollment without rewriting the program", async () => {
    const preview = compileBrainCoachAssignment(intent(), inventory);
    const [program] = buildBrainCoachAssignmentPrograms({
      assignmentId: ASSIGNMENT_ID,
      version: 1,
      createdAt: NOW.toISOString(),
      preview,
    });
    const historyRows = [{
      program_key: program!.key,
      state: "closed",
      started_at: NOW.toISOString(),
      ended_at: NOW.toISOString(),
      slots: program!.slots,
    }];
    const { pool, calls } = fakePool(historyRows);
    const result = await rollbackBrainCoachAssignment(pool, {
      profileId: "member-1",
      actorUserId: "member-1",
      assignmentId: ASSIGNMENT_ID,
    });

    expect(result.assignment.state).toBe("active");
    expect(calls.some((call) => call.sql.includes("insert into public.bc_programs"))).toBe(false);
    expect(calls.filter((call) => call.sql.includes("insert into public.bc_member_programs"))).toHaveLength(1);
  });

  it("refuses rollback when an old pinned release is no longer eligible", async () => {
    const preview = compileBrainCoachAssignment(intent(), inventory);
    const [program] = buildBrainCoachAssignmentPrograms({
      assignmentId: ASSIGNMENT_ID,
      version: 1,
      createdAt: NOW.toISOString(),
      preview,
    });
    const historyRows = [{
      program_key: program!.key,
      state: "closed",
      started_at: NOW.toISOString(),
      ended_at: NOW.toISOString(),
      slots: program!.slots.map((slot) => ({ ...slot, contentVersion: "retired-release" })),
    }];
    const { pool, calls } = fakePool(historyRows);

    await expect(rollbackBrainCoachAssignment(pool, {
      profileId: "member-1",
      actorUserId: "member-1",
      assignmentId: ASSIGNMENT_ID,
    })).rejects.toMatchObject({ preview: { status: "red" } });

    expect(calls.some((call) => call.sql.includes("insert into public.bc_member_programs"))).toBe(false);
    expect(calls.at(-1)?.sql).toBe("rollback");
  });

  it("groups Touch and Voice programs into one assignment version", async () => {
    const either = intent();
    either.modePolicy = "either";
    either.preferredMode = "touch";
    either.fallbackMode = "voice";
    either.difficulty.voice = { ...either.difficulty.touch! };
    const voiceInventory = inventory.map((entry, index) => ({
      ...entry,
      mode: "voice" as const,
      releasedContentItemIds: [`00000000-0000-4000-8000-00000000000${index + 1}`],
    }));
    const preview = compileBrainCoachAssignment(either, [...inventory, ...voiceInventory]);
    const programs = buildBrainCoachAssignmentPrograms({ assignmentId: ASSIGNMENT_ID, version: 2, createdAt: NOW.toISOString(), preview });
    const rows = programs.map((program) => ({
      program_key: program.key,
      state: "active",
      started_at: NOW.toISOString(),
      ended_at: null,
      slots: program.slots,
    }));

    const versions = await listBrainCoachAssignmentVersions({ query: async () => ({ rows }) } as never, "member-1");
    expect(versions).toHaveLength(1);
    expect(versions[0]).toMatchObject({
      assignmentId: ASSIGNMENT_ID,
      version: 2,
      state: "active",
      programs: { touch: expect.any(String), voice: expect.any(String) },
    });
    expect(programs).toHaveLength(1);
    expect(programs[0]?.modes).toEqual(["touch", "voice"]);
    expect(versions[0]?.programs.touch).toBe(versions[0]?.programs.voice);
    expect(programs[0]?.slots.find((slot) => slot.deliveryMode === "voice")).toMatchObject({
      deliveryMode: "voice",
      contentItemIds: voiceInventory[0]!.releasedContentItemIds,
    });
  });

  it("refuses to create an unpinned Voice assignment program", () => {
    const voice = intent();
    voice.modePolicy = "voice";
    voice.preferredMode = "voice";
    voice.difficulty = { voice: { ...voice.difficulty.touch! } };
    const preview = compileBrainCoachAssignment(voice, inventory.map((entry) => ({ ...entry, mode: "voice" as const })));

    expect(() => buildBrainCoachAssignmentPrograms({
      assignmentId: ASSIGNMENT_ID,
      version: 1,
      createdAt: NOW.toISOString(),
      preview,
    })).toThrow("explicit released content allowlist");
  });
});
