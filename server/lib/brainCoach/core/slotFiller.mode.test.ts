import { describe, expect, it, vi } from "vitest";
import type { BrainCoachStorage } from "../storage/interface.js";
import type { Activity, ContentItem, MemberContext, ProgramDefinition } from "./types.js";
import { SlotFiller } from "./slotFiller.js";

function fixture(activity: Activity) {
  const item: ContentItem = {
    id: "item-1",
    activityKey: activity.key,
    level: 1,
    language: "es",
    payload: { prompt: "Prueba" },
    contentVersion: "v1",
    isActive: true,
  };
  const storage = {
    getActivity: vi.fn(async () => activity),
    listActivitiesByArea: vi.fn(async () => [activity]),
    getAreaLevel: vi.fn(async () => ({ level: 1, updatedAt: null })),
    getLevelParams: vi.fn(async () => ({})),
    listContentItems: vi.fn(async () => [item]),
    listContentServes: vi.fn(async () => []),
    getActivityRecency: vi.fn(async () => []),
  } as unknown as BrainCoachStorage;
  return { storage, item };
}

const member: MemberContext = { profileId: "member-1", language: "es", hasScreen: true };

function program(mode: "screen" | "voice" | "hybrid", slotMode?: "screen" | "voice"): ProgramDefinition {
  return {
    key: "pilot",
    name: "Pilot",
    slots: [{ kind: "activity", activityKey: "riddles", ...(slotMode ? { mode: slotMode } : {}) }],
    supportedModes: [mode],
    sessionsWeek: 1,
    sessionTarget: 1,
    minutes: 5,
    signatureActivityKey: "riddles",
    needsScreen: false,
  };
}

describe("Brain Coach slot delivery modes", () => {
  it("uses the declared slot mode in a hybrid session", async () => {
    const activity: Activity = {
      key: "riddles",
      area: "words",
      needsScreen: false,
      screenCapable: false,
      voiceCapable: true,
      isActive: true,
    };
    const { storage } = fixture(activity);
    const plan = await new SlotFiller(storage, () => 0).nextStep(
      member, program("hybrid", "voice"), 0, [], "hybrid",
    );

    expect(plan.mode).toBe("voice");
  });

  it("rejects hybrid programs whose slots have no declared mode", async () => {
    const activity: Activity = {
      key: "riddles",
      area: "words",
      needsScreen: false,
      screenCapable: false,
      voiceCapable: true,
      isActive: true,
    };
    const { storage } = fixture(activity);
    await expect(new SlotFiller(storage).nextStep(
      member, program("hybrid"), 0, [], "hybrid",
    )).rejects.toThrow("explicit mode for every slot");
  });

  it("does not offer a screen-only activity in a voice slot", async () => {
    const activity: Activity = {
      key: "number_trails",
      area: "focus",
      needsScreen: true,
      screenCapable: true,
      voiceCapable: false,
      isActive: true,
    };
    const { storage } = fixture(activity);
    const voiceProgram = { ...program("voice", "voice"), slots: [{ kind: "activity" as const, activityKey: "number_trails" }] };
    await expect(new SlotFiller(storage).nextStep(
      member, voiceProgram, 0, [], "voice",
    )).rejects.toThrow("not runnable in voice mode");
  });

  it("does not offer a screen-dependent voice activity without a screen", async () => {
    const activity: Activity = {
      key: "riddles",
      area: "words",
      needsScreen: true,
      screenCapable: true,
      voiceCapable: true,
      isActive: true,
    };
    const { storage } = fixture(activity);
    await expect(new SlotFiller(storage).nextStep(
      { ...member, hasScreen: false }, program("voice", "voice"), 0, [], "voice",
    )).rejects.toThrow("not runnable in voice mode");
  });

  it("does not offer a voice-only activity in a screen slot", async () => {
    const activity: Activity = {
      key: "riddles",
      area: "words",
      needsScreen: false,
      screenCapable: false,
      voiceCapable: true,
      isActive: true,
    };
    const { storage } = fixture(activity);
    await expect(new SlotFiller(storage).nextStep(
      member, program("screen", "screen"), 0, [], "screen",
    )).rejects.toThrow("not runnable in screen mode");
  });
});
