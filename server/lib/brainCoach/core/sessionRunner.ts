import type { BrainCoachStorage } from "../storage/interface.js";
import type {
  MemberContext, ProgramDefinition, SessionMode, SessionRecord,
  SessionStep, SessionStepResult,
} from "./types.js";
import { accuracyFromRaw } from "./accuracy.js";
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
    const registered = this.programs.find((candidate) => candidate.key === program.key);
    if (!registered) throw new Error(`Program ${program.key} is not provisioned`);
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
    const program = this.requireProgram(session.programKey);
    const existing = await this.storage.getSessionStep(sessionId, stepIndex);
    if (!existing) throw new Error(`Session step ${stepIndex} does not exist`);
    let recordedStep = existing;
    if (!existing.completed) {
      const saved = await this.storage.recordSessionStep({
        sessionId, stepIndex, rawResponse, accuracyPct: accuracyFromRaw(rawResponse),
      });
      recordedStep = saved.step;
    }
    const member: MemberContext = {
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
    const program = this.requireProgram(session.programKey);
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
    const steps = await this.storage.listSessionSteps(sessionId);
    const abandoned = await this.storage.abandonSession(sessionId);
    if (!session.abandoned) {
      // Work already completed still counts toward levels and recency, while
      // the storage implementation leaves sessions_completed unchanged.
      await this.leveller.evaluate(session.profileId, steps.filter((entry) => entry.completed).map((entry) => entry.area));
    }
    return abandoned;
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
    const plan = await this.slotFiller.nextStep(member, program, nextIndex, steps);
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
      completed: false,
    });
    // A concurrent retry may have created the same step. Resolve from the row.
    return created.contentItemId === (plan.contentItem?.id ?? null)
      ? { session, step: created, plan }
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
    return { session, step, plan: { activity, level: step.level, params, contentItem: item } };
  }

  private async requireOpenSession(id: string): Promise<SessionRecord> {
    const session = await this.storage.getSession(id);
    if (!session) throw new Error("Session does not exist");
    if (session.completedAt || session.abandoned) throw new Error("Session is closed");
    return session;
  }
  private requireProgram(key: string): ProgramDefinition {
    const program = this.programs.find((candidate) => candidate.key === key);
    if (!program) throw new Error(`Program ${key} is not provisioned`);
    return program;
  }
}
