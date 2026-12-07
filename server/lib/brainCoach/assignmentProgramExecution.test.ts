import { describe, expect, it } from "vitest";
import { InMemoryBrainCoachStorage } from "./__tests__/inMemoryStorage.js";
import { SessionRunner } from "./core/sessionRunner.js";
import { SlotFiller } from "./core/slotFiller.js";
import type { ProgramDefinition } from "./core/types.js";

describe("database-backed Brain Coach assignment programs", () => {
  it("resolves a dynamic program and pins its exact level and content version", async () => {
    const storage = new InMemoryBrainCoachStorage();
    const member = { profileId: "member-1", language: "en", hasScreen: true };
    const program: ProgramDefinition = {
      key: "bca_1_00000000000040008000000000000123_e",
      name: "Brain Coach assignment v1 — Touch or Voice",
      slots: [{
        kind: "activity",
        activityKey: "memory_match",
        level: 2,
        contentVersion: "reviewed-v2",
        deliveryMode: "screen",
      }, {
        kind: "activity",
        activityKey: "reverse_digits",
        level: 1,
        contentVersion: "voice-v1",
        deliveryMode: "voice",
      }],
      sessionsWeek: 3,
      sessionTarget: 3,
      minutes: 10,
      signatureActivityKey: "memory_match",
      needsScreen: true,
    };

    storage.setMemberContext(member);
    storage.addProgram(program);
    storage.setMemberProgram(member.profileId, program.key);
    storage.addActivity({
      key: "memory_match",
      area: "memory",
      needsScreen: true,
      supportsScreen: true,
      isActive: true,
    });
    storage.setLevel(member.profileId, "memory", 1);
    storage.addLevelParams("memory_match", 2, {});
    storage.addContent({
      id: "content-wrong-version",
      activityKey: "memory_match",
      level: 2,
      language: "en",
      payload: {},
      contentVersion: "reviewed-v1",
      isActive: true,
    });
    storage.addContent({
      id: "content-pinned-version",
      activityKey: "memory_match",
      level: 2,
      language: "en",
      payload: {},
      contentVersion: "reviewed-v2",
      isActive: true,
    });

    const runner = new SessionRunner(storage, new SlotFiller(storage, () => 0), []);
    const started = await runner.startSession(member, program, "screen", "assignment-session-1");

    expect(started.currentStep?.step.level).toBe(2);
    expect(started.currentStep?.step.contentItemId).toBe("content-pinned-version");
    expect(started.currentStep?.step.contentVersion).toBe("reviewed-v2");
  });

  it("does not run a Voice assignment through the Touch session path", async () => {
    const storage = new InMemoryBrainCoachStorage();
    const program: ProgramDefinition = {
      key: "bca_1_00000000000040008000000000000123_v",
      name: "Brain Coach assignment v1 — Voice",
      slots: [{ kind: "activity", activityKey: "reverse_digits", deliveryMode: "voice" }],
      sessionsWeek: 3,
      sessionTarget: 3,
      minutes: 5,
      signatureActivityKey: "reverse_digits",
      needsScreen: false,
    };
    const member = { profileId: "member-1", language: "en", hasScreen: true };
    storage.setMemberContext(member);
    storage.addProgram(program);
    storage.setMemberProgram(member.profileId, program.key);

    const runner = new SessionRunner(storage, new SlotFiller(storage, () => 0), []);
    await expect(runner.startSession(member, program, "screen", "wrong-mode-session"))
      .rejects.toThrow("not provisioned for screen delivery");
  });
});
