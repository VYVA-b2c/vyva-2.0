import type {
  Activity, ActivityRecency, Area, AreaLevel, ContentItem, ContentServe,
  MemberContext, ProgramDefinition, CompletedAreaStep, SessionMode, SessionRecord, SessionStep,
} from "../core/types.js";

export interface BrainCoachStorage {
  getActivity(key: string): Promise<Activity | null>;
  listActivitiesByArea(area: Area): Promise<Activity[]>;
  getAreaLevel(profileId: string, area: Area): Promise<AreaLevel>;
  getLevelParams(activityKey: string, level: number): Promise<import('../core/types.js').JsonObject>;
  getActivityRecency(profileId: string, activityKeys: string[]): Promise<ActivityRecency[]>;
  listContentItems(activityKey: string, level: number, language: string): Promise<ContentItem[]>;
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
    sessionId: string; stepIndex: number; rawResponse: unknown; accuracyPct: number | null;
  }): Promise<{ step: SessionStep; newlyCompleted: boolean }>;
  completeSession(sessionId: string): Promise<{ session: SessionRecord; newlyCompleted: boolean }>;
  abandonSession(sessionId: string): Promise<SessionRecord>;
  getLastCompletedSteps(profileId: string, area: Area, limit: number): Promise<CompletedAreaStep[]>;
  setAreaLevel(profileId: string, area: Area, level: number): Promise<void>;
}
