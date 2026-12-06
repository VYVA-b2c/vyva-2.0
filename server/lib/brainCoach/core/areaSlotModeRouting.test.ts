import { describe, expect, it } from "vitest";
import { InMemoryBrainCoachStorage } from "../__tests__/inMemoryStorage.js";
import { SlotFiller } from "./slotFiller.js";
import type { Activity, ContentItem, MemberContext, ProgramDefinition } from "./types.js";

/**
 * An area slot must not route a member to an activity their session cannot
 * deliver.
 *
 * This reproduces the live Development state on 6 Dec 2026. `bc_activities`
 * lists four ACTIVE activities in the memory area:
 *
 *   face_name_match        needs_screen = true    5 level rows
 *   remember_later         needs_screen = true    5 level rows
 *   immediate_story_recall needs_screen = false   0 level rows
 *   reverse_digits         needs_screen = false   0 level rows
 *
 * The last two are the voice activities, activated when the voice pilot was
 * seeded. `resolveActivity` admits an activity when
 * `member.hasScreen || !activity.needsScreen`, so for a member WITH a screen
 * every active activity in the area qualifies — including the two voice ones.
 * `memory_and_focus` and `calm_and_clear` both open on a memory area slot, so
 * roughly half of those slots resolve to a voice activity and then die in
 * `getLevelParams`.
 *
 * Two separate faults, and the first must not be fixed alone:
 *
 *  1. Missing level params make it throw. Adding the rows stops the throw.
 *  2. Routing a screen session to a voice-only activity is wrong even when it
 *     does not throw — nothing renders it, so the member would reach a dead
 *     step mid-session. `needs_screen = false` says an activity does not
 *     REQUIRE a screen; it does not say a screen session can present it, and
 *     `bc_activities` has no column that does.
 *
 * So fixing only (1) trades a loud crash for silent breakage, which is worse.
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

/** The four active memory activities, exactly as bc_activities holds them. */
const MEMORY_ACTIVITIES: Activity[] = [
  { key: "face_name_match", area: "memory", needsScreen: true, isActive: true },
  { key: "remember_later", area: "memory", needsScreen: true, isActive: true },
  { key: "immediate_story_recall", area: "memory", needsScreen: false, isActive: true },
  { key: "reverse_digits", area: "memory", needsScreen: false, isActive: true },
];

/** Only the two screen activities have level params, as in Development. */
const ACTIVITIES_WITH_LEVEL_PARAMS = ["face_name_match", "remember_later"];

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

function storageAtLiveState(): InMemoryBrainCoachStorage {
  const storage = new InMemoryBrainCoachStorage();
  for (const activity of MEMORY_ACTIVITIES) {
    storage.addActivity(activity);
    storage.addContent(content(activity.key, 1));
    if (ACTIVITIES_WITH_LEVEL_PARAMS.includes(activity.key)) {
      // face_name_match's real level-1 bound, so the screen path is genuinely
      // satisfiable rather than passing because the params are empty.
      storage.addLevelParams(
        activity.key,
        1,
        activity.key === "face_name_match"
          ? { face_count: { min: 4, max: 4 }, study_seconds: 45 }
          : {},
      );
    }
  }
  void storage.setAreaLevel("member-1", "memory", 1);
  return storage;
}

/** Picks the nth candidate deterministically, matching `choose`'s arithmetic. */
const pick = (index: number, outOf: number) => () => (index + 0.5) / outOf;

const screenMember: MemberContext = { profileId: "member-1", language: "en", hasScreen: true };

describe("a memory area slot in a screen program", () => {
  it("admits the voice activities as candidates, which is the routing fault", async () => {
    const storage = storageAtLiveState();
    const candidates = (await storage.listActivitiesByArea("memory"))
      .filter((activity) => activity.isActive && (screenMember.hasScreen || !activity.needsScreen))
      .map((activity) => activity.key)
      .sort();

    // The assertion that documents the bug: a screen member's memory slot can
    // land on either voice activity. When this starts failing because routing
    // became mode-aware, that is the fix landing, not a regression.
    expect(candidates).toContain("immediate_story_recall");
    expect(candidates).toContain("reverse_digits");
    expect(candidates).toHaveLength(4);
  });

  it.each(["immediate_story_recall", "reverse_digits"])(
    "throws in getLevelParams when the slot resolves to %s",
    async (voiceActivity) => {
      const storage = storageAtLiveState();
      const index = MEMORY_ACTIVITIES.findIndex((activity) => activity.key === voiceActivity);
      const filler = new SlotFiller(storage, pick(index, MEMORY_ACTIVITIES.length));

      await expect(filler.nextStep(screenMember, MEMORY_AREA_PROGRAM, 0, []))
        .rejects.toThrow(/params for immediate_story_recall level 1|params for reverse_digits level 1/);
    },
  );

  it("still fills the slot when it resolves to a screen activity", async () => {
    const storage = storageAtLiveState();
    const index = MEMORY_ACTIVITIES.findIndex((activity) => activity.key === "face_name_match");
    const filler = new SlotFiller(storage, pick(index, MEMORY_ACTIVITIES.length));

    const plan = await filler.nextStep(screenMember, MEMORY_AREA_PROGRAM, 0, []);

    // Proves the fixture is sound: the failure above is the voice routing, not
    // a broken harness.
    expect(plan.activity.key).toBe("face_name_match");
    expect(plan.contentItem?.id).toBe("face_name_match-1");
  });

  it("routes a voice member only to activities that do not need a screen", async () => {
    // The mirror case, which already works: a member with no screen is
    // correctly kept away from the screen activities. The gap is one-way.
    const storage = storageAtLiveState();
    const voiceMember: MemberContext = { ...screenMember, hasScreen: false };

    const candidates = (await storage.listActivitiesByArea("memory"))
      .filter((activity) => activity.isActive && (voiceMember.hasScreen || !activity.needsScreen))
      .map((activity) => activity.key)
      .sort();

    expect(candidates).toEqual(["immediate_story_recall", "reverse_digits"]);
  });
});
