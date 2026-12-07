import type { BrainCoachStorage } from "../storage/interface.js";
import type {
  Activity, ActivityRecency, Area, AreaLevel, ContentAsset, ContentItem, ContentServe, JsonObject,
  MemberContext, ProgramDefinition, CompletedAreaStep, SessionMode, SessionRecord, SessionStep,
} from "../core/types.js";

export class InMemoryBrainCoachStorage implements BrainCoachStorage {
  readonly memberContexts = new Map<string, MemberContext>();
  readonly contentAssets = new Map<string, ContentAsset>();
  readonly activities = new Map<string, Activity>();
  readonly programs = new Map<string, ProgramDefinition>();
  readonly levelParams = new Map<string, JsonObject>();
  readonly contentItems = new Map<string, ContentItem>();
  readonly sessions = new Map<string, SessionRecord>();
  readonly steps = new Map<string, SessionStep>();
  readonly areaLevels = new Map<string, AreaLevel>();
  readonly activePrograms = new Map<string, string>();
  private sequence = 0;
  readonly sessionsCompletedByProgram = new Map<string, number>();

  setMemberContext(value: MemberContext): void { this.memberContexts.set(value.profileId, value); }
  addProgram(value: ProgramDefinition): void { this.programs.set(value.key, value); }
  async getProgramDefinition(programKey: string): Promise<ProgramDefinition | null> {
    return this.programs.get(programKey) ?? null;
  }
  addContentAsset(value: ContentAsset): void { this.contentAssets.set(value.id, value); }
  async getMemberContext(profileId: string): Promise<MemberContext | null> {
    return this.memberContexts.get(profileId) ?? null;
  }
  async listContentAssets(ids: readonly string[]): Promise<ContentAsset[]> {
    return ids.map((id) => this.contentAssets.get(id)).filter((asset): asset is ContentAsset => Boolean(asset));
  }

  addActivity(value: Activity): void { this.activities.set(value.key, value); }
  addLevelParams(activityKey: string, level: number, params: JsonObject): void {
    this.levelParams.set(`${activityKey}:${level}`, params);
  }
  addContent(value: ContentItem): void { this.contentItems.set(value.id, value); }
  setMemberProgram(profileId: string, programKey: string, id = `mp-${profileId}-${programKey}`): void {
    this.activePrograms.set(`${profileId}:${programKey}`, id);
  }
  setLevel(profileId: string, area: Area, level: number, updatedAt: Date | null = null): void {
    this.areaLevels.set(`${profileId}:${area}`, { level, updatedAt });
  }
  seedScorableSteps(profileId: string, area: Area, accuracies: number[], createdAt = new Date()): void {
    const sessionId = `seed-session-${++this.sequence}`;
    this.sessions.set(sessionId, {
      id: sessionId, profileId, memberProgramId: "seed-program", programKey: "seed",
      mode: "screen", language: "es", source: "program", clientResultId: sessionId,
      startedAt: createdAt, completedAt: createdAt, abandoned: false,
    });
    accuracies.forEach((accuracyPct, index) => this.steps.set(`${sessionId}:${index}`, {
      id: `seed-step-${this.sequence}-${index}`, sessionId, stepIndex: index,
      activityKey: "seed_activity", area, level: 1, contentItemId: null,
      contentVersion: null, rawResponse: {}, accuracyPct, completed: true,
      createdAt: new Date(createdAt.getTime() + index),
    }));
  }

  async getActivity(key: string): Promise<Activity | null> { return this.activities.get(key) ?? null; }
  async listActivitiesByArea(area: Area): Promise<Activity[]> {
    return [...this.activities.values()].filter((entry) => entry.area === area && entry.isActive);
  }
  async getAreaLevel(profileId: string, area: Area): Promise<AreaLevel> {
    return this.areaLevels.get(`${profileId}:${area}`) ?? { level: 1, updatedAt: null };
  }
  async getLevelParams(activityKey: string, level: number): Promise<JsonObject> {
    const result = this.levelParams.get(`${activityKey}:${level}`);
    if (!result) throw new Error(`No fixture params for ${activityKey} level ${level}`);
    return result;
  }
  async getActivityRecency(profileId: string, activityKeys: string[]): Promise<ActivityRecency[]> {
    return activityKeys.map((activityKey) => {
      const dates = [...this.steps.values()]
        .filter((entry) => entry.activityKey === activityKey && this.sessions.get(entry.sessionId)?.profileId === profileId)
        .map((entry) => entry.createdAt.getTime());
      return { activityKey, lastServedAt: dates.length ? new Date(Math.max(...dates)) : null };
    });
  }
  async listContentItems(activityKey: string, level: number, language: string, contentVersion?: string): Promise<ContentItem[]> {
    return [...this.contentItems.values()].filter((item) =>
      item.activityKey === activityKey && item.level === level && item.isActive
      && (item.language === language || item.language === null)
      && (!contentVersion || item.contentVersion === contentVersion));
  }
  async listContentServes(profileId: string, activityKey: string, level: number): Promise<ContentServe[]> {
    const result: ContentServe[] = [];
    for (const entry of this.steps.values()) {
      const session = this.sessions.get(entry.sessionId);
      if (session?.profileId === profileId && entry.activityKey === activityKey && entry.level === level && entry.contentItemId) {
        result.push({ contentItemId: entry.contentItemId, servedAt: entry.createdAt });
      }
    }
    return result.sort((a, b) => a.servedAt.getTime() - b.servedAt.getTime());
  }
  async getActiveMemberProgramId(profileId: string, programKey: string): Promise<string | null> {
    return this.activePrograms.get(`${profileId}:${programKey}`) ?? null;
  }
  async getSessionByClientResult(profileId: string, clientResultId: string): Promise<SessionRecord | null> {
    return [...this.sessions.values()].find((entry) => entry.profileId === profileId && entry.clientResultId === clientResultId) ?? null;
  }
  async createSession(input: {
    profile: MemberContext; memberProgramId: string; program: ProgramDefinition;
    mode: SessionMode; clientResultId: string;
  }): Promise<SessionRecord> {
    const existing = await this.getSessionByClientResult(input.profile.profileId, input.clientResultId);
    if (existing) return existing;
    const id = `session-${++this.sequence}`;
    const value: SessionRecord = {
      id, profileId: input.profile.profileId, memberProgramId: input.memberProgramId,
      programKey: input.program.key, mode: input.mode, language: input.profile.language,
      source: "program", clientResultId: input.clientResultId, startedAt: new Date(),
      completedAt: null, abandoned: false,
    };
    this.sessions.set(id, value);
    return value;
  }
  async getSession(sessionId: string): Promise<SessionRecord | null> { return this.sessions.get(sessionId) ?? null; }
  async getContentItem(id: string): Promise<ContentItem | null> { return this.contentItems.get(id) ?? null; }
  async listSessionSteps(sessionId: string): Promise<SessionStep[]> {
    return [...this.steps.values()].filter((entry) => entry.sessionId === sessionId).sort((a, b) => a.stepIndex - b.stepIndex);
  }
  async getSessionStep(sessionId: string, stepIndex: number): Promise<SessionStep | null> {
    return this.steps.get(`${sessionId}:${stepIndex}`) ?? null;
  }
  async createSessionStep(input: Omit<SessionStep, "id" | "createdAt">): Promise<SessionStep> {
    const key = `${input.sessionId}:${input.stepIndex}`;
    const existing = this.steps.get(key);
    if (existing) return existing;
    const value: SessionStep = { ...input, id: `step-${++this.sequence}`, createdAt: new Date() };
    this.steps.set(key, value);
    return value;
  }
  async recordSessionStep(input: {
    sessionId: string; stepIndex: number; rawResponse: unknown; accuracyPct: number | null;
  }): Promise<{ step: SessionStep; newlyCompleted: boolean }> {
    const key = `${input.sessionId}:${input.stepIndex}`;
    const existing = this.steps.get(key);
    if (!existing) throw new Error("step missing");
    if (existing.completed) return { step: existing, newlyCompleted: false };
    const saved = { ...existing, rawResponse: input.rawResponse, accuracyPct: input.accuracyPct, completed: true };
    this.steps.set(key, saved);
    return { step: saved, newlyCompleted: true };
  }
  async completeSession(sessionId: string): Promise<{ session: SessionRecord; newlyCompleted: boolean }> {
    const existing = this.sessions.get(sessionId);
    if (!existing) throw new Error("session missing");
    if (existing.completedAt || existing.abandoned) return { session: existing, newlyCompleted: false };
    const saved = { ...existing, completedAt: new Date() };
    this.sessions.set(sessionId, saved);
    this.sessionsCompletedByProgram.set(existing.memberProgramId, (this.sessionsCompletedByProgram.get(existing.memberProgramId) ?? 0) + 1);
    return { session: saved, newlyCompleted: true };
  }
  async abandonSession(sessionId: string): Promise<SessionRecord> {
    const existing = this.sessions.get(sessionId);
    if (!existing) throw new Error("session missing");
    const saved = existing.completedAt ? existing : { ...existing, abandoned: true };
    this.sessions.set(sessionId, saved);
    return saved;
  }
  async getLastCompletedSteps(profileId: string, area: Area, limit: number): Promise<CompletedAreaStep[]> {
    return [...this.steps.values()]
      .filter((entry) => entry.completed
        && entry.area === area && this.sessions.get(entry.sessionId)?.profileId === profileId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, limit)
      .map((entry) => ({ area: entry.area, accuracyPct: entry.accuracyPct, createdAt: entry.createdAt }));
  }
  async setAreaLevel(profileId: string, area: Area, level: number): Promise<void> {
    this.areaLevels.set(`${profileId}:${area}`, { level, updatedAt: new Date() });
  }
}
