import { describe, expect, it } from "vitest";
import { brainCoachPrograms } from "../programs/definitions.js";
import { InMemoryBrainCoachStorage } from "../__tests__/inMemoryStorage.js";
import { Leveller } from "./leveller.js";
import { SessionRunner } from "./sessionRunner.js";
import { SlotFiller } from "./slotFiller.js";
import type { Activity, ContentItem, JsonObject, MemberContext, ProgramDefinition } from "./types.js";

const memoryProgram = brainCoachPrograms[0]!;
const member: MemberContext = { profileId: "member-1", language: "es", hasScreen: true };
const bounds: Record<string, Array<[number, number]>> = {
  face_name_match: [[4,4],[5,5],[6,6],[7,7],[8,8]],
  remember_later: [[18,24],[28,35],[40,55],[56,66],[67,78]],
  number_trails: [[5,8],[10,12],[14,15],[18,18],[25,25]],
  dual_task_walk: [[10,12],[14,16],[18,20],[22,25],[28,30]],
  category_sort: [[12,14],[16,18],[20,22],[24,26],[28,30]],
  listen_closely: [[18,18],[24,24],[30,30],[34,36],[38,38]],
  breath_garden: [[0,0],[0,0],[0,0],[0,0],[0,0]],
};
const activityRows: Activity[] = [
  { key: "face_name_match", area: "memory", needsScreen: true, supportsScreen: true, isActive: true },
  { key: "remember_later", area: "memory", needsScreen: true, supportsScreen: true, isActive: true },
  { key: "number_trails", area: "focus", needsScreen: true, supportsScreen: true, isActive: true },
  { key: "dual_task_walk", area: "focus", needsScreen: true, supportsScreen: true, isActive: true },
  { key: "category_sort", area: "thinking", needsScreen: true, supportsScreen: true, isActive: true },
  { key: "listen_closely", area: "focus", needsScreen: true, supportsScreen: true, isActive: true },
  { key: "breath_garden", area: "calm", needsScreen: true, supportsScreen: true, isActive: true },
];

function arrayPayload(key: string, count: number): JsonObject {
  if (key === "face_name_match") return { persona_ids: Array.from({ length: count }, (_, i) => `persona-${i}`) };
  // These mirror the real payload shapes in bc_content_items. Simplified
  // fixtures would let the scorers pass without ever scoring anything.
  if (key === "remember_later") return {
    ongoing_task_rule: "shape_circle",
    filler_stream: Array.from({ length: count }, (_, i) => ({
      type: "shape", value: i % 3 === 0 ? "circle" : "triangle", matches_rule: i % 3 === 0,
    })),
    intentions: [{ type: "time", target_delay_seconds: 43, tolerance_seconds: 8 }],
  };
  if (key === "number_trails") return {
    nodes: Array.from({ length: count }, (_, i) => ({ x: (i % 5) / 5, y: Math.floor(i / 5) / 5, label: String(i + 1) })),
  };
  if (key === "dual_task_walk") return {
    start_number: 100,
    symbol_stream: Array.from({ length: count }, (_, i) => ["●", "★", "■", "▲"][i % 4]),
    expected_answers: [93, 86, 79],
    match_indices: [2, 4],
  };
  if (key === "category_sort") return { card_ids: Array.from({ length: count }, (_, i) => `card-${i}`), rules: [] };
  if (key === "listen_closely") return {
    mode: "count_compare", distractor_events: [],
    ambient_layer: { type: "soft_room", intensity: "low" },
    target_sound_character: "drip",
    target_event_times: Array.from({ length: 3 }, (_, i) => 2500 + i * 6500),
  };
  return {};
}
function paramsFor(key: string, level: number): JsonObject {
  const [min, max] = bounds[key]![level - 1]!;
  const boundKey = ({
    face_name_match: "face_count", remember_later: "filler_item_count",
    number_trails: "node_count", dual_task_walk: "symbol_count",
    category_sort: "card_count", listen_closely: "duration_seconds",
  } as Record<string, string>)[key];
  const params: JsonObject = boundKey ? { [boundKey]: { min, max } } : {};
  if (key === "face_name_match") Object.assign(params, { study_seconds: 45, recall_modes: ["name_to_face"] });
  if (key === "remember_later") Object.assign(params, { round_duration_seconds: 35, filler_item_interval_ms: 1900, round_type: "event_based" });
  if (key === "number_trails") Object.assign(params, { par_time_seconds: 30, trail_type: "numeric" });
  if (key === "dual_task_walk") Object.assign(params, { round_duration_ms: 30000 });
  if (key === "listen_closely") Object.assign(params, { response_window_ms: 1630 });
  return params;
}
/**
 * A fully correct response in each activity's real contract. Replaces the old
 * `{ correct, attempted }`, which the engine no longer honours: a client does
 * not get to report its own accuracy.
 */
function perfectResponse(key: string, payload: JsonObject): JsonObject {
  if (key === "number_trails") {
    const nodes = (payload.nodes ?? []) as Array<{ label: string }>;
    return { taps: nodes.map((_node, index) => index), completion_time_ms: 20000 };
  }
  if (key === "face_name_match") {
    const ids = (payload.persona_ids ?? []) as string[];
    return { picks: ids.map((id) => ({ prompt_name: `Name ${id}`, chosen_persona_id: id })) };
  }
  if (key === "remember_later") {
    const filler = (payload.filler_stream ?? []) as Array<{ matches_rule?: boolean }>;
    const taps = filler.map((entry, index) => (entry.matches_rule ? index : -1)).filter((index) => index >= 0);
    return { ongoing_taps: taps, intention_fires: [{ intention_index: 0, at_seconds: 43 }] };
  }
  if (key === "dual_task_walk") {
    return {
      serial_answers: (payload.expected_answers ?? []) as number[],
      match_taps: (payload.match_indices ?? []) as number[],
    };
  }
  if (key === "listen_closely") {
    const character = payload.target_sound_character;
    const times = (payload.target_event_times ?? []) as number[];
    return typeof character === "string"
      ? { counts: { [character]: times.length } }
      : { taps_ms: times };
  }
  return {};
}

function makeItem(key: string, level: number, index: number, language: string | null = "es"): ContentItem {
  const [min] = bounds[key]![level - 1]!;
  return {
    id: `${key}-l${level}-${index}`, activityKey: key, level, language,
    payload: arrayPayload(key, min), contentVersion: "test", isActive: true,
  };
}
function setup(): InMemoryBrainCoachStorage {
  const storage = new InMemoryBrainCoachStorage();
  for (const activity of activityRows) {
    storage.addActivity(activity);
    for (let level = 1; level <= 5; level += 1) {
      storage.addLevelParams(activity.key, level, paramsFor(activity.key, level));
      if (activity.key !== "breath_garden") {
        for (let index = 0; index < 3; index += 1) {
          storage.addContent(makeItem(activity.key, level, index, activity.key === "listen_closely" ? null : "es"));
        }
      }
    }
  }
  // face_name_match scores by resolving a prompted name to its persona through
  // the content assets, so the personas its payloads reference must exist.
  for (let index = 0; index < 8; index += 1) {
    const id = `persona-${index}`;
    storage.addContentAsset({
      id, activityKey: "face_name_match", kind: "persona",
      attributes: {}, labels: { name_es: `Name ${id}`, name_en: `Name ${id}` }, isActive: true,
    });
  }
  storage.setMemberContext(member);
  storage.setMemberProgram(member.profileId, memoryProgram.key);
  return storage;
}

describe("Brain Coach engine core", () => {
  it("resolves the member's area level and selects content inside its bounds", async () => {
    const storage = setup();
    storage.setLevel(member.profileId, "memory", 2);
    const filler = new SlotFiller(storage, () => 0);
    const plan = await filler.nextStep(member, memoryProgram, 0, [], "screen");
    expect(plan.level).toBe(2);
    expect(plan.activity.key).toBe("remember_later");
    const payloadCount = (plan.contentItem.payload.filler_stream as unknown[]).length;
    const range = plan.params.filler_item_count as { min: number; max: number };
    expect(payloadCount).toBeGreaterThanOrEqual(range.min);
    expect(payloadCount).toBeLessThanOrEqual(range.max);
  });

  it("never serves face_name_match twice in Memory and Focus", async () => {
    const storage = setup();
    const runner = new SessionRunner(storage, new SlotFiller(storage, () => 0), [memoryProgram]);
    const start = await runner.startSession(member, memoryProgram, "screen", "duplicate-check");
    const seen: string[] = [];
    let current = start.currentStep!;
    for (let index = 0; index < 3; index += 1) {
      seen.push(current.step.activityKey);
      const recorded = await runner.recordStep(
        start.session.id, index,
        perfectResponse(current.step.activityKey, current.plan.contentItem?.payload ?? {}),
      );
      if (recorded.nextStep) current = recorded.nextStep;
    }
    expect(seen).toHaveLength(3);
    expect(new Set(seen).size).toBe(3);
    expect(seen.filter((key) => key === "face_name_match")).toHaveLength(1);
  });

  it("does not repeat content before exhausting each activity and level pool", async () => {
    const storage = setup();
    const oneSlot: ProgramDefinition = {
      ...memoryProgram, key: "one-memory-slot",
      slots: [{ kind: "activity", activityKey: "remember_later" }],
    };
    const runner = new SessionRunner(storage, new SlotFiller(storage, () => 0), [oneSlot]);
    storage.setMemberProgram(member.profileId, oneSlot.key);
    for(let level=1;level<=5;level++)for(let index=3;index<20;index++){
      storage.addContent(makeItem("remember_later",level,index));
    }
    const servedByLevel = new Map<number, string[]>();
    for (let index = 0; index < 20; index += 1) {
      const opened = await runner.startSession(member, oneSlot, "screen", `pool-${index}`);
      const current = opened.currentStep!;
      const list = servedByLevel.get(current.step.level) ?? [];
      list.push(current.step.contentItemId!);
      servedByLevel.set(current.step.level, list);
      await runner.recordStep(
        opened.session.id, 0,
        perfectResponse(current.step.activityKey, current.plan.contentItem?.payload ?? {}),
      );
      await runner.completeSession(opened.session.id);
    }
    expect(storage.sessionsCompletedByProgram.get(`mp-${member.profileId}-${oneSlot.key}`)).toBe(20);
    for (const [level, ids] of servedByLevel) {
      const poolSize = (await storage.listContentItems("remember_later", level, "es")).length;
      expect(ids.slice(0, poolSize).length).toBe(new Set(ids.slice(0, poolSize)).size);
    }
  });

  it("never replays an exhausted pool",async()=>{
    const storage=setup();
    storage.listContentServes=async(_profile,key,level)=>(await storage.listContentItems(key,level,"es"))
      .map(item=>({contentItemId:item.id,servedAt:new Date()}));
    await expect(new SlotFiller(storage,()=>0).nextStep(member,memoryProgram,0,[],"screen")).rejects.toThrow("No unseen exercise");
  });

  it("supports generated breathing content without a content item", async () => {
    const storage = setup();
    const program = brainCoachPrograms[1]!;
    storage.setMemberProgram(member.profileId, program.key);
    const runner = new SessionRunner(storage, new SlotFiller(storage, () => 0), [program]);
    const start = await runner.startSession(member, program, "screen", "breath-generated");
    expect(start.currentStep?.step.activityKey).toBe("breath_garden");
    expect(start.currentStep?.step.contentItemId).toBeNull();
    expect(start.currentStep?.plan.contentItem).toBeNull();
  });

  it("serves the language-independent soundscape from its level bucket", async () => {
    const storage = setup();
    storage.setLevel(member.profileId, "focus", 2);
    const plan = await new SlotFiller(storage, () => 0).nextStep(
      member, { ...memoryProgram, slots: [{ kind: "activity", activityKey: "listen_closely" }] }, 0, [], "screen",
    );
    expect(plan.level).toBe(2);
    expect(plan.contentItem.language).toBeNull();
  });

  it("uses random tie-breaking instead of activity-key ordering", async () => {
    const storage = setup();
    const focusProgram: ProgramDefinition = { ...memoryProgram, slots: [{ kind: "area", area: "focus" }] };
    const first = await new SlotFiller(storage, () => 0).nextStep(member, focusProgram, 0, [], "screen");
    const secondMember = { ...member, profileId: "member-2" };
    const second = await new SlotFiller(storage, () => 0.999).nextStep(secondMember, focusProgram, 0, [], "screen");
    expect(first.activity.key).not.toBe(second.activity.key);
  });

  it("never offers a screen-required activity to a member without a screen", async () => {
    const storage = setup();
    storage.addActivity({ key: "voice_memory", area: "memory", needsScreen: false, supportsScreen: false, isActive: true });
    storage.addLevelParams("voice_memory", 1, { filler_item_count: { min: 1, max: 1 } });
    storage.addContent({
      id: "voice_memory-item", activityKey: "voice_memory", level: 1, language: "es",
      payload: { filler_stream: ["x"] }, contentVersion: "test", isActive: true,
    });
    const noScreen = { ...member, hasScreen: false };
    // A member with no screen can only be in a voice session; a screen one
    // is refused upstream by sessionRunner.
    const plan = await new SlotFiller(storage, () => 0).nextStep(
      noScreen, { ...memoryProgram, slots: [{ kind: "area", area: "memory" }] }, 0, [], "voice",
    );
    expect(plan.activity.needsScreen).toBe(false);
  });

  it("raises a level once after four 90% steps and enforces the seven-day cooldown", async () => {
    const storage = setup();
    const leveller = new Leveller(storage);
    const now = new Date();
    storage.seedScorableSteps(member.profileId, "memory", [90, 90, 90, 90], new Date(now.getTime() - 10000));
    const first = await leveller.evaluate(member.profileId, ["memory"], now);
    expect(first[0]?.level).toBe(2);
    storage.seedScorableSteps(member.profileId, "memory", [92, 90, 88, 90], new Date(now.getTime() + 10000));
    const second = await leveller.evaluate(member.profileId, ["memory"], new Date(now.getTime() + 1000));
    expect(second[0]?.level).toBe(2);
    expect(second[0]?.reason).toBe("cooldown");
  });

  it("resumes the same server step for a retry with the same client result id", async () => {
    const storage = setup();
    const runner = new SessionRunner(storage, new SlotFiller(storage, () => 0), [memoryProgram]);
    const first = await runner.startSession(member, memoryProgram, "screen", "resume-key");
    const retry = await runner.startSession(member, memoryProgram, "screen", "resume-key");
    expect(retry.session.id).toBe(first.session.id);
    expect(retry.session.clientResultId).toBe("resume-key");
    expect(retry.currentStep?.step.id).toBe(first.currentStep?.step.id);
    expect(storage.sessions.size).toBe(1);
  });

  it("uses completed work from an abandoned session for levelling without advancing the course", async () => {
    const storage = setup();
    const oneSlot: ProgramDefinition = {
      ...memoryProgram, key: "one-abandonable-slot",
      slots: [{ kind: "activity", activityKey: "remember_later" }],
    };
    storage.setMemberProgram(member.profileId, oneSlot.key);
    storage.seedScorableSteps(member.profileId, "memory", [90, 90, 90], new Date());
    const runner = new SessionRunner(storage, new SlotFiller(storage, () => 0), [oneSlot]);
    const start = await runner.startSession(member, oneSlot, "screen", "abandon-with-work");
    await runner.recordStep(
      start.session.id, 0,
      perfectResponse(start.currentStep!.step.activityKey, start.currentStep!.plan.contentItem?.payload ?? {}),
    );
    const abandoned = await runner.abandonSession(start.session.id);
    expect(abandoned.abandoned).toBe(true);
    expect((await storage.getAreaLevel(member.profileId, "memory")).level).toBe(2);
    expect(storage.sessionsCompletedByProgram.get(start.session.memberProgramId) ?? 0).toBe(0);
  });

  it("ignores a client that reports its own accuracy", async () => {
    const storage = setup();
    const runner = new SessionRunner(storage, new SlotFiller(storage, () => 0), [memoryProgram]);
    const start = await runner.startSession(member, memoryProgram, "screen", "self-reported");
    // The shape the legacy contracts used, plus an outright claim.
    const recorded = await runner.recordStep(start.session.id, 0, {
      accuracy_pct: 100, overall_accuracy_pct: 100, correct: 10, attempted: 10, nodes_correct: 10, nodes_total: 10,
    });
    // Either 0 (payload was scoreable, the response answered nothing) or null
    // (the response did not carry this activity's contract at all). Never the
    // number the client asked for.
    expect(recorded.recordedStep.accuracyPct === null || recorded.recordedStep.accuracyPct === 0).toBe(true);
  });

  it("scores from the served content, not from counts the client sends", async () => {
    const storage = setup();
    const runner = new SessionRunner(storage, new SlotFiller(storage, () => 0), [memoryProgram]);
    const start = await runner.startSession(member, memoryProgram, "screen", "served-content");
    const step = start.currentStep!;
    const payload = step.plan.contentItem!.payload;
    const recorded = await runner.recordStep(start.session.id, 0, perfectResponse(step.step.activityKey, payload));
    expect(recorded.recordedStep.accuracyPct).toBe(100);
  });

  it("lowers one level after four 40% steps and clamps at level one", async () => {
    const storage = setup();
    storage.setLevel(member.profileId, "focus", 2);
    storage.seedScorableSteps(member.profileId, "focus", [40, 40, 40, 40], new Date("2026-11-01T00:00:00.000Z"));
    const leveller = new Leveller(storage);
    const down = await leveller.evaluate(member.profileId, ["focus"], new Date("2026-11-30T00:00:00.000Z"));
    expect(down[0]?.level).toBe(1);
    storage.seedScorableSteps(member.profileId, "focus", [40, 40, 40, 40], new Date("2026-11-30T00:00:00.000Z"));
    const clamped = await leveller.evaluate(member.profileId, ["focus"], new Date("2026-12-08T00:00:00.000Z"));
    expect(clamped[0]?.level).toBe(1);
  });

  it("serves a step with its referenced assets resolved", async () => {
    // A face_name_match payload is a bare list of persona ids, so without this
    // a client is handed UUIDs and has nothing to render. Its only other route
    // to a name would be the legacy face_name_personas table, which is content
    // the engine did not serve.
    const storage = setup();
    const runner = new SessionRunner(storage, new SlotFiller(storage, () => 0), [memoryProgram]);
    const start = await runner.startSession(member, memoryProgram, "screen", "assets-resolved");

    let faceStep = start.currentStep!;
    let index = 0;
    while (faceStep.step.activityKey !== "face_name_match") {
      const payload = faceStep.plan.contentItem!.payload;
      const recorded = await runner.recordStep(start.session.id, index, perfectResponse(faceStep.step.activityKey, payload));
      faceStep = recorded.nextStep!;
      index += 1;
    }

    const ids = faceStep.plan.contentItem!.payload.persona_ids as string[];
    expect(ids.length).toBeGreaterThan(0);
    expect(faceStep.assets.map((asset) => asset.id).sort()).toEqual([...ids].sort());
    // Resolved, not just counted: the name is what the activity renders.
    expect(faceStep.assets[0]!.labels.name_es).toBeTruthy();
    // Retrying the open session must resolve the stored step's assets too,
    // not only the freshly planned step.
    const resumed = await runner.startSession(member, memoryProgram, "screen", "assets-resolved");
    expect(resumed.currentStep?.step.id).toBe(faceStep.step.id);
    expect(resumed.currentStep?.assets).toEqual(faceStep.assets);
  });

  it("serves no assets for a payload that references none", async () => {
    const storage = setup();
    storage.setLevel(member.profileId, "memory", 2);
    const runner = new SessionRunner(storage, new SlotFiller(storage, () => 0), [memoryProgram]);
    const start = await runner.startSession(member, memoryProgram, "screen", "assets-empty");
    // remember_later carries its whole round in the payload.
    expect(start.currentStep!.step.activityKey).toBe("remember_later");
    expect(start.currentStep!.assets).toEqual([]);
  });
});

it("requires fresh scored steps after a level change, even after cooldown",async()=>{
 const storage=setup();
 const now=new Date();
 storage.seedScorableSteps(member.profileId,"memory",[100,100,100,100],new Date(now.getTime()-2000));
 storage.setLevel(member.profileId,"memory",2,now);
 const later=new Date(now.getTime()+8*86400000);
 const leveller=new Leveller(storage);
 const [held]=await leveller.evaluate(member.profileId,["memory"],later);
 expect(held).toMatchObject({level:2,reason:"insufficient_data"});
 storage.seedScorableSteps(member.profileId,"memory",[90,90,90,90],new Date(now.getTime()+1000));
 expect((await leveller.evaluate(member.profileId,["memory"],later))[0]?.level).toBe(3);
});
