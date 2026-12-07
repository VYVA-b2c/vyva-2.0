import type {
  Activity, ActivityRecency, Area, AreaLevel, ContentAsset, ContentItem, ContentServe,
  MemberContext, ProgramDefinition, CompletedAreaStep, SessionMode, SessionRecord, SessionStep,
} from "../core/types.js";

export interface BrainCoachStorage {
  /**
   * The member's own engine state. Read it rather than assuming: a member with
   * no screen must never be offered a `needs_screen` activity, and defaulting
   * `hasScreen` to true silently breaks that on every step after the first.
   */
  getMemberContext(profileId: string): Promise<MemberContext | null>;
  /** Resolve immutable database-backed assignment programs as well as built-ins. */
  getProgramDefinition(programKey: string): Promise<ProgramDefinition | null>;
  /** Assets a content item's payload references, so scorers can stay pure. */
  listContentAssets(ids: readonly string[]): Promise<ContentAsset[]>;
  getActivity(key: string): Promise<Activity | null>;
  listActivitiesByArea(area: Area): Promise<Activity[]>;
  getAreaLevel(profileId: string, area: Area): Promise<AreaLevel>;
  getLevelParams(activityKey: string, level: number): Promise<import('../core/types.js').JsonObject>;
  getActivityRecency(profileId: string, activityKeys: string[]): Promise<ActivityRecency[]>;
  listContentItems(activityKey: string, level: number, language: string, contentVersion?: string): Promise<ContentItem[]>;
  listContentServes(profileId: string, activityKey: string, level: number): Promise<ContentServe[]>;
  getActiveMemberProgramId(profileId: string, programKey: string): Promise<string | null>;
  getSessionByClientResult(profileId: string, clientResultId: string): Promise<SessionRecord | null>;
  createSession(input: {
    profile: MemberContext; memberProgramId: string; program: ProgramDefinition;
    mode: SessionMode; clientResultId: string;
  }): Promise<SessionRecord>;
  getSession(sessionId: string): Promise<SessionRecord | null>;
  getContentItem(id: string): Promise<ContentItem | null>;
  listSessionSteps(sessionId: string): Promise<SessionStep[]>;
  getSessionStep(sessionId: string, stepIndex: number): Promise<SessionStep | null>;
  createSessionStep(input: Omit<SessionStep, "id" | "createdAt">): Promise<SessionStep>;
  recordSessionStep(input: {
    sessionId: string; stepIndex: number; rawResponse: unknown;
    accuracyPct: number | null; score?: number | null;
  }): Promise<{ step: SessionStep; newlyCompleted: boolean }>;
  completeSession(sessionId: string): Promise<{ session: SessionRecord; newlyCompleted: boolean }>;
  abandonSession(sessionId: string): Promise<SessionRecord>;
  getLastCompletedSteps(profileId: string, area: Area, limit: number): Promise<CompletedAreaStep[]>;
  setAreaLevel(profileId: string, area: Area, level: number): Promise<void>;
}
