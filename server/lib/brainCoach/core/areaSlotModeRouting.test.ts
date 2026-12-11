import { describe, expect, it } from "vitest";
import { InMemoryBrainCoachStorage } from "../__tests__/inMemoryStorage.js";
import { SlotFiller } from "./slotFiller.js";
import type { Activity, ContentItem, MemberContext, ProgramDefinition, SessionMode } from "./types.js";

/**
 * An area slot must not route a session to an activity it cannot deliver.
 *
 * The bug this guards, as it stood in Development on 6 Dec 2026.
 * `bc_activities` lists four ACTIVE activities in the memory area; two are the
 * voice ones, switched on for the voice pilot:
 *
 *   face_name_match        needs_screen = true    5 level rows
 *   remember_later         needs_screen = true    5 level rows
 *   immediate_story_recall needs_screen = false   0 level rows
 *   reverse_digits         needs_screen = false   0 level rows
 *
 * `resolveActivity` admitted an activity when
 * `member.hasScreen || !activity.needsScreen`. For a member WITH a screen the
 * first clause short-circuits true, so every active activity in the area
 * qualified, both voice ones included. `memory_and_focus` and
 * `calm_and_clear` each open on a memory area slot, so roughly half of those
 * slots resolved to a voice activity and then threw in `getLevelParams`. Ten
 * program/activity routes were failing across all four active programs.
 *
 * Two gates now, which is the point: `needsScreen` is a member capability and
 * cannot also answer delivery, because "does not require a screen" is not
 * "can be shown on one". `reverse_digits` has no component at all, so adding
 * the missing level rows alone would have turned the crash into a dead step
 * mid-session — a worse trade. `supportsScreen` answers delivery, and the
 * SESSION's mode decides it rather than the member's device: someone holding a
 * phone still has a screen while running a voice session.
 */

const MEMORY_AREA_PROGRAM: ProgramDefinition = {
  key: "memory_and_focus",
  name: "Memory and Focus",
  slots: [{ kind: "area", area: "memory" }],
  sessionsWeek: 4,
  sessionTarget: 12,
  minutes: 10,
  signatureActivityKey: "face_name_match",
  needsScreen: true,
};

const NAMED_VOICE_PROGRAM: ProgramDefinition = {
  ...MEMORY_AREA_PROGRAM,
  key: "voice_practice_en_v1",
  name: "Voice practice (English) v1",
  slots: [{ kind: "activity", activityKey: "reverse_digits" }],
  needsScreen: false,
};

const CONTROLLED_TOUCH_PROGRAM: ProgramDefinition = {
  ...MEMORY_AREA_PROGRAM,
  key: "touch_memory_pilot_v1",
  name: "Touch Memory Pilot v1",
  slots: [{ kind: "activity", activityKey: "memory_match" }],
};

/** The four active memory activities, as bc_activities holds them. */
const MEMORY_ACTIVITIES: Activity[] = [
  { key: "face_name_match", area: "memory", needsScreen: true, supportsScreen: true, isActive: true },
  { key: "remember_later", area: "memory", needsScreen: true, supportsScreen: true, isActive: true },
  { key: "immediate_story_recall", area: "memory", needsScreen: false, supportsScreen: false, isActive: true },
  { key: "reverse_digits", area: "memory", needsScreen: false, supportsScreen: false, isActive: true },
];

function content(activityKey: string, index: number): ContentItem {
  return {
    id: `${activityKey}-${index}`,
    activityKey,
    level: 1,
    language: "en",
    payload: activityKey === "face_name_match"
      ? { persona_ids: ["p1", "p2", "p3", "p4"] }
      : { prompt: "served by the engine" },
    contentVersion: "test",
    isActive: true,
  };
}

function storage(): InMemoryBrainCoachStorage {
  const store = new InMemoryBrainCoachStorage();
  for (const activity of MEMORY_ACTIVITIES) {
    store.addActivity(activity);
    store.addContent(content(activity.key, 1));
    for (let level = 1; level <= 5; level += 1) {
      // face_name_match carries its real level-1 bound, so the screen path is
      // genuinely satisfiable rather than passing on empty params. Migration
      // 0126 gives the voice activities bound-free params, because their
      // difficulty is the content item's level, not a render knob.
      store.addLevelParams(
        activity.key,
        level,
        activity.key === "face_name_match"
          ? { face_count: { min: 4, max: 4 }, study_seconds: 45 }
          : activity.supportsScreen
            ? {}
            : { difficulty_source: "content_level", delivery: "voice" },
      );
    }
  }
  void store.setAreaLevel("member-1", "memory", 1);
  return store;
}

/** Picks the nth candidate deterministically, matching `choose`'s arithmetic. */
const pick = (index: number, outOf: number) => () => (index + 0.5) / outOf;

const withScreen: MemberContext = { profileId: "member-1", language: "en", hasScreen: true };
const withoutScreen: MemberContext = { ...withScreen, hasScreen: false };

async function candidatesFor(member: MemberContext, mode: SessionMode): Promise<string[]> {
  const store = storage();
  const filler = new SlotFiller(store, pick(0, MEMORY_ACTIVITIES.length));
  const seen = new Set<string>();
  // Walk every candidate by exhausting the area: each call must refuse to use
  // an activity already used, so the set it will serve comes out one at a time.
  for (let attempt = 0; attempt < MEMORY_ACTIVITIES.length; attempt += 1) {
    const used = [...seen].map((key, index) => ({
      id: `s${index}`, sessionId: "s", stepIndex: index, activityKey: key,
      area: "memory" as const, level: 1, contentItemId: null, contentVersion: null,
      rawResponse: null, accuracyPct: null, score: null, completed: true, createdAt: new Date(),
    }));
    try {
      const plan = await filler.nextStep(member, MEMORY_AREA_PROGRAM, 0, used, mode);
      seen.add(plan.activity.key);
    } catch {
      break;
    }
  }
  return [...seen].sort();
}

describe("area slot routing respects the session mode", () => {
  it("keeps an explicit-only pilot activity out of area slots but serves its named slot", async () => {
    const store = storage();
    store.addActivity({
      key: "memory_match", area: "memory", needsScreen: true, supportsScreen: true,
      areaSlotEligible: false, isActive: true,
    });
    store.addLevelParams("memory_match", 1, { difficulty_source: "content_level", delivery: "screen" });
    store.addContent(content("memory_match", 1));

    expect((await store.listActivitiesByArea("memory")).map((entry) => entry.key)).not.toContain("memory_match");
    const plan = await new SlotFiller(store, pick(0, 1))
      .nextStep(withScreen, CONTROLLED_TOUCH_PROGRAM, 0, [], "screen");
    expect(plan.activity.key).toBe("memory_match");
  });

  it("serves a screen session only the activities that render on screen", async () => {
    // The regression. Before the fix this returned all four, and resolving to
    // either voice activity threw in getLevelParams.
    expect(await candidatesFor(withScreen, "screen")).toEqual(["face_name_match", "remember_later"]);
  });

  it("serves a voice session only the activities that need no screen", async () => {
    expect(await candidatesFor(withScreen, "voice")).toEqual(["immediate_story_recall", "reverse_digits"]);
  });

  it("decides on the session mode, not the member's device", async () => {
    // A member holding a phone still has a screen while doing a voice session.
    // If hasScreen decided delivery, this would hand them face_name_match.
    const voiceOnPhone = await candidatesFor(withScreen, "voice");
    const voiceWithoutScreen = await candidatesFor(withoutScreen, "voice");
    expect(voiceOnPhone).toEqual(voiceWithoutScreen);
  });

  it("still refuses a screen-only activity to a member who has no screen", async () => {
    // The capability gate, which is separate and must survive the fix.
    expect(await candidatesFor(withoutScreen, "screen")).toEqual([]);
  });

  it("fills a named voice slot in a voice session", async () => {
    const plan = await new SlotFiller(storage(), pick(0, 1))
      .nextStep(withScreen, NAMED_VOICE_PROGRAM, 0, [], "voice");

    expect(plan.activity.key).toBe("reverse_digits");
    expect(plan.contentItem?.id).toBe("reverse_digits-1");
    // Bound-free params: the content item's level carries difficulty, so the
    // item must survive satisfiesBounds rather than be filtered out.
    expect(plan.params).toMatchObject({ difficulty_source: "content_level" });
  });

  it("refuses a named voice slot in a screen session, naming the mode", async () => {
    await expect(
      new SlotFiller(storage(), pick(0, 1)).nextStep(withScreen, NAMED_VOICE_PROGRAM, 0, [], "screen"),
    ).rejects.toThrow(/reverse_digits is not runnable for this member in screen mode/);
  });
});
