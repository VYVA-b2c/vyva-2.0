import type { BrainCoachStorage } from "../storage/interface.js";
import type {
  Activity, ContentItem, JsonObject, MemberContext, ProgramDefinition, SessionMode, SessionStep, Slot, StepPlan,
} from "./types.js";

const parameterPayloadPaths: Record<string, string> = {
  face_count: "persona_ids",
  card_count: "card_ids",
  symbol_count: "symbol_stream",
  node_count: "nodes",
  filler_item_count: "filler_stream",
};

function readPayloadMeasure(item: ContentItem, boundName: string): number | null {
  const path = parameterPayloadPaths[boundName];
  if (path) {
    const value = item.payload[path];
    if (Array.isArray(value)) return value.length;
    if (typeof value === "string") return [...value].length;
    return null;
  }
  // Soundscape duration is intentionally not copied into payload. Its source
  // duration assigned the item to the selected level during the 1b import.
  if (boundName === "duration_seconds") return null;
  return null;
}

function satisfiesBounds(item: ContentItem, params: JsonObject): boolean {
  for (const [key, value] of Object.entries(params)) {
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    const bound = value as Record<string, unknown>;
    if (typeof bound.min !== "number" || typeof bound.max !== "number") continue;
    const measure = readPayloadMeasure(item, key);
    // Soundscape duration is represented by the content item's level because
    // Phase 1b intentionally keeps timing/count settings out of payload.
    if (measure === null && key === "duration_seconds") continue;
    if (measure !== null && (measure < bound.min || measure > bound.max)) return false;
    if (measure === null) return false;
  }
  return true;
}

function choose<T>(items: T[], random: () => number): T {
  if (items.length === 0) throw new Error("Cannot choose from an empty candidate set");
  const value = random();
  const index = Math.min(items.length - 1, Math.max(0, Math.floor(value * items.length)));
  return items[index]!;
}

function chooseLeastRecentActivity(
  activities: Activity[],
  recency: Map<string, Date | null>,
  random: () => number,
): Activity {
  const neverPlayed = activities.filter((activity) => recency.get(activity.key) == null);
  if (neverPlayed.length) return choose(neverPlayed, random);
  const minimum = Math.min(...activities.map((activity) => recency.get(activity.key)!.getTime()));
  return choose(activities.filter((activity) => recency.get(activity.key)!.getTime() === minimum), random);
}

export class SlotFiller {
  constructor(
    private readonly storage: BrainCoachStorage,
    private readonly random: () => number = Math.random,
  ) {}

  async nextStep(
    member: MemberContext,
    program: ProgramDefinition,
    slotIndex: number,
    sessionSoFar: readonly SessionStep[],
    mode: SessionMode,
  ): Promise<StepPlan> {
    const slot = program.slots[slotIndex];
    if (!slot) throw new RangeError(`Program ${program.key} has no slot at index ${slotIndex}`);

    const used = new Set(sessionSoFar.map((step) => step.activityKey));
    const activity = await this.resolveActivity(member, program, slot, slotIndex, used, mode);
    const activityLevel = await this.storage.getAreaLevel(member.profileId, activity.area);
    const level = slot.kind === "activity" && slot.level
      ? Math.max(1, Math.min(5, slot.level))
      : Math.max(1, Math.min(5, Math.min(activityLevel.level, slot.kind === "area" ? slot.maxLevel ?? 5 : 5)));
    const levelRows = await this.storage.listContentItems(
      activity.key,
      level,
      member.language,
      slot.kind === "activity" ? slot.contentVersion : undefined,
    );
    // An absent language match may still be served through language-independent content.
    const matchingLanguage = levelRows.filter((item) => item.language === member.language || item.language === null);
    const params = (await this.getLevelParams(activity.key, level));
    const eligible = matchingLanguage.filter((item) => item.isActive && satisfiesBounds(item, params));
    // Breath garden creates the breathing pattern itself and intentionally has
    // no content_items row; all other runnable activities require reviewed content.
    if (activity.key === "breath_garden" && eligible.length === 0) {
      return { activity, level, params, contentItem: null };
    }
    if (eligible.length === 0) {
      throw new Error(`No active content satisfies ${activity.key} level ${level}`);
    }

    const serves = await this.storage.listContentServes(member.profileId, activity.key, level);
    const servedAt = new Map<string, number>();
    for (const serve of serves) {
      const previous = servedAt.get(serve.contentItemId) ?? Number.NEGATIVE_INFINITY;
      servedAt.set(serve.contentItemId, Math.max(previous, serve.servedAt.getTime()));
    }
    const unserved = eligible.filter((item) => !servedAt.has(item.id));
    let contentItem: ContentItem;
    if (unserved.length) {
      contentItem = choose(unserved, this.random);
    } else {
      const oldest = Math.min(...eligible.map((item) => servedAt.get(item.id) ?? Number.POSITIVE_INFINITY));
      contentItem = choose(eligible.filter((item) => servedAt.get(item.id) === oldest), this.random);
    }
    return { activity, level, params, contentItem };
  }

  private async resolveActivity(
    member: MemberContext,
    program: ProgramDefinition,
    slot: Slot,
    slotIndex: number,
    used: Set<string>,
    mode: SessionMode,
  ): Promise<Activity> {
    // Two independent gates, and conflating them is what broke the touch
    // programs. `member.hasScreen` is a capability read off the profile, not
    // the session's mode — a member with a phone in their hand still has a
    // screen while running a voice session, so it cannot decide delivery.
    //
    //   capability: a member with no screen can never be offered a
    //               needs-screen activity, in any mode.
    //   delivery:   a screen session can only serve what renders on a screen;
    //               a voice session can only serve what runs without one.
    //
    // Before this, the rule was `member.hasScreen || !activity.needsScreen`,
    // which short-circuited true for every active activity whenever the member
    // had a screen. A memory area slot in `memory_and_focus` therefore
    // resolved to `immediate_story_recall` or `reverse_digits` about half the
    // time and then threw in `getLevelParams`.
    const isRunnable = (activity: Activity | null): activity is Activity => {
      if (!activity || !activity.isActive) return false;
      if (activity.needsScreen && !member.hasScreen) return false;
      return mode === "screen" ? activity.supportsScreen : !activity.needsScreen;
    };

    if (slot.kind === "activity") {
      const activity = await this.storage.getActivity(slot.activityKey);
      if (!isRunnable(activity)) throw new Error(`Activity ${slot.activityKey} is not runnable for this member in ${mode} mode`);
      if (used.has(activity.key)) throw new Error(`Activity ${activity.key} was already used in this session`);
      return activity;
    }

    const reserved = new Set(
      program.slots.slice(slotIndex + 1)
        .filter((later): later is Extract<Slot, { kind: "activity" }> => later.kind === "activity")
        .map((later) => later.activityKey),
    );
    const candidates = (await this.storage.listActivitiesByArea(slot.area))
      .filter(isRunnable)
      .filter((activity) => !used.has(activity.key) && !reserved.has(activity.key));
    if (!candidates.length) throw new Error(`No runnable, unused activity for area ${slot.area} in ${mode} mode`);

    const lastServed = await this.storage.getActivityRecency(
      member.profileId,
      candidates.map((candidate) => candidate.key),
    );
    const recency = new Map(lastServed.map((row) => [row.activityKey, row.lastServedAt]));
    return chooseLeastRecentActivity(candidates, recency, this.random);
  }

  private async getLevelParams(activityKey: string, level: number): Promise<JsonObject> {
    // Storage deliberately exposes the authored level parameters as opaque JSON.
    return this.storage.getLevelParams(activityKey, level);
  }
}
