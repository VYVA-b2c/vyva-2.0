import type { BrainCoachStorage } from "../storage/interface.js";
import type {
  ContentAsset, JsonObject, MemberContext, ProgramDefinition, SessionMode, SessionRecord,
  SessionStep, SessionStepResult,
} from "./types.js";
import { scoreStep } from "./scoring/index.js";
import { Leveller } from "./leveller.js";
import { SlotFiller } from "./slotFiller.js";

export interface SessionStartResult {
  session: SessionRecord;
  currentStep: SessionStepResult | null;
}
export interface RecordStepResult {
  session: SessionRecord;
  recordedStep: SessionStep;
  nextStep: SessionStepResult | null;
}

/**
 * Asset ids a payload references. Only `persona_ids` and `card_ids` exist
 * today; a payload with neither resolves to no assets and its scorer works
 * from the payload alone.
 */
function collectAssetIds(payload: JsonObject | undefined): string[] {
  if (!payload) return [];
  const ids = new Set<string>();
  for (const key of ["persona_ids", "card_ids"]) {
    const value = payload[key];
    if (!Array.isArray(value)) continue;
    for (const entry of value) if (typeof entry === "string") ids.add(entry);
  }
  return [...ids];
}

function programForMode(program: ProgramDefinition, mode: SessionMode): ProgramDefinition {
  const slots = program.slots.filter((slot) =>
    slot.kind !== "activity" || !slot.deliveryMode || slot.deliveryMode === mode);
  if (!slots.length) throw new Error(`Program ${program.key} is not provisioned for ${mode} delivery`);
  return { ...program, slots, needsScreen: mode === "screen" && program.needsScreen };
}

export class SessionRunner {
  private readonly leveller: Leveller;

  constructor(
    private readonly storage: BrainCoachStorage,
    private readonly slotFiller: SlotFiller,
    private readonly programs: readonly ProgramDefinition[],
  ) {
    this.leveller = new Leveller(storage);
  }

  async startSession(
    member: MemberContext,
    program: ProgramDefinition,
    mode: SessionMode,
    clientResultId: string,
  ): Promise<SessionStartResult> {
    if (!clientResultId.trim()) throw new Error("clientResultId is required to deduplicate session retries");
    const registered = programForMode(await this.requireProgram(program.key), mode);
    if (registered.needsScreen && !member.hasScreen) throw new Error(`Program ${registered.key} requires a screen`);
    // Resume by idempotency key before checking active enrollment: a dropped
    // connection must not strand the session if enrollment changed meanwhile.
    const prior = await this.storage.getSessionByClientResult(member.profileId, clientResultId);
    if (prior) {
      if (prior.programKey !== registered.key) throw new Error("clientResultId is already bound to another program");
      if (prior.completedAt || prior.abandoned) throw new Error("This client_result_id belongs to a closed session");
      return { session: prior, currentStep: await this.ensureCurrentStep(prior, member, registered) };
    }
    const memberProgramId = await this.storage.getActiveMemberProgramId(member.profileId, registered.key);
    if (!memberProgramId) throw new Error(`Member has no active ${registered.key} program`);

    // The unique profile_id/client_result_id key also closes concurrent start retries.
    const session = await this.storage.createSession({ profile: member, memberProgramId, program: registered, mode, clientResultId });
    if (session.programKey !== registered.key) throw new Error("clientResultId is already bound to another program");
    if (session.completedAt || session.abandoned) {
      throw new Error("This client_result_id belongs to a closed session");
    }
    return { session, currentStep: await this.ensureCurrentStep(session, member, registered) };
  }

  async recordStep(sessionId: string, stepIndex: number, rawResponse: unknown): Promise<RecordStepResult> {
    const session = await this.requireOpenSession(sessionId);
    const program = programForMode(await this.requireProgram(session.programKey), session.mode);
    const existing = await this.storage.getSessionStep(sessionId, stepIndex);
    if (!existing) throw new Error(`Session step ${stepIndex} does not exist`);
    let recordedStep = existing;
    if (!existing.completed) {
      // Score against the content that was actually served, read back by
      // content_item_id. Nothing in rawResponse decides the member's accuracy:
      // the legacy contracts had clients post their own accuracy_pct and
      // correct counts, which made the level a number the client chose.
      const item = existing.contentItemId ? await this.storage.getContentItem(existing.contentItemId) : null;
      const assetIds = collectAssetIds(item?.payload);
      const [assets, params] = await Promise.all([
        assetIds.length ? this.storage.listContentAssets(assetIds) : Promise.resolve([]),
        this.storage.getLevelParams(existing.activityKey, existing.level),
      ]);
      const scored = scoreStep({
        activityKey: existing.activityKey,
        payload: item?.payload ?? null,
        assets,
        params,
        language: item?.language ?? session.language,
        raw: rawResponse,
      });
      const saved = await this.storage.recordSessionStep({
        sessionId, stepIndex, rawResponse,
        accuracyPct: scored.accuracyPct, score: scored.score,
      });
      recordedStep = saved.step;
    }
    // Read the member's real state. Assuming a screen silently offers
    // screen-only activities to a member who has none on every later step.
    const member: MemberContext = (await this.storage.getMemberContext(session.profileId)) ?? {
      profileId: session.profileId,
      language: session.language,
      hasScreen: true,
    };
    return {
      session,
      recordedStep,
      nextStep: await this.ensureCurrentStep(session, member, program),
    };
  }

  async completeSession(sessionId: string): Promise<SessionRecord> {
    const session = await this.requireOpenSession(sessionId);
    const program = programForMode(await this.requireProgram(session.programKey), session.mode);
    const steps = await this.storage.listSessionSteps(sessionId);
    if (steps.length !== program.slots.length || steps.some((entry) => !entry.completed)) {
      throw new Error("Cannot complete a session until every program slot is recorded");
    }
    const completed = await this.storage.completeSession(sessionId);
    if (completed.newlyCompleted) {
      await this.leveller.evaluate(session.profileId, steps.map((entry) => entry.area));
    }
    return completed.session;
  }

  async abandonSession(sessionId: string): Promise<SessionRecord> {
    const session = await this.storage.getSession(sessionId);
    if (!session) throw new Error("Session does not exist");
    if (session.completedAt) throw new Error("Completed session cannot be abandoned");
    if (!session.abandoned) {
      const steps = await this.storage.listSessionSteps(sessionId);
      // Evaluate before closing the row so a leveller error remains retryable.
      // Work already done counts for levels; storage never increments course count here.
      await this.leveller.evaluate(session.profileId, steps.filter((entry) => entry.completed).map((entry) => entry.area));
    }
    return this.storage.abandonSession(sessionId);
  }

  private async ensureCurrentStep(
    session: SessionRecord,
    member: MemberContext,
    program: ProgramDefinition,
  ): Promise<SessionStepResult | null> {
    const steps = await this.storage.listSessionSteps(session.id);
    const pending = steps.find((entry) => !entry.completed);
    if (pending) return this.resolveStoredStep(pending);
    const nextIndex = steps.length;
    if (nextIndex >= program.slots.length) return null;
    // The session's own mode decides delivery, not the member's device. A
    // member with a screen running a voice session must still be served voice
    // activities, and vice versa.
    const plan = await this.slotFiller.nextStep(member, program, nextIndex, steps, session.mode);
    const created = await this.storage.createSessionStep({
      sessionId: session.id,
      stepIndex: nextIndex,
      activityKey: plan.activity.key,
      area: plan.activity.area,
      level: plan.level,
      contentItemId: plan.contentItem?.id ?? null,
      contentVersion: plan.contentItem?.contentVersion ?? null,
      rawResponse: null,
      accuracyPct: null,
      score: null,
      completed: false,
    });
    // A concurrent retry may have created the same step. Resolve from the row.
    return created.contentItemId === (plan.contentItem?.id ?? null)
      ? { session, step: created, plan, assets: await this.resolveAssets(plan.contentItem?.payload) }
      : this.resolveStoredStep(created);
  }

  private async resolveStoredStep(step: SessionStep): Promise<SessionStepResult> {
    const [item, activity, params, session] = await Promise.all([
      step.contentItemId ? this.storage.getContentItem(step.contentItemId) : Promise.resolve(null),
      this.storage.getActivity(step.activityKey),
      this.storage.getLevelParams(step.activityKey, step.level),
      this.storage.getSession(step.sessionId),
    ]);
    if (!activity || !session) throw new Error("Stored session step references missing session or activity");
    if (!item && step.activityKey !== "breath_garden") throw new Error("Served session step is missing its content item");
    return {
      session, step,
      plan: { activity, level: step.level, params, contentItem: item },
      assets: await this.resolveAssets(item?.payload),
    };
  }

  /** The assets a payload names by id, so a client has something to render. */
  private async resolveAssets(payload: JsonObject | undefined): Promise<readonly ContentAsset[]> {
    const ids = collectAssetIds(payload);
    return ids.length ? this.storage.listContentAssets(ids) : [];
  }

  private async requireOpenSession(id: string): Promise<SessionRecord> {
    const session = await this.storage.getSession(id);
    if (!session) throw new Error("Session does not exist");
    if (session.completedAt || session.abandoned) throw new Error("Session is closed");
    return session;
  }
  private async requireProgram(key: string): Promise<ProgramDefinition> {
    const program = this.programs.find((candidate) => candidate.key === key)
      ?? await this.storage.getProgramDefinition(key);
    if (!program) throw new Error(`Program ${key} is not provisioned`);
    return program;
  }
}
