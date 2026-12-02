export type Area = "memory" | "words" | "focus" | "thinking" | "calm";
export type DeliveryMode = "screen" | "voice";
export type SessionMode = DeliveryMode | "hybrid";
export type JsonObject = Record<string, unknown>;

export type Slot =
  | { kind: "area"; area: Area; maxLevel?: number; mode?: DeliveryMode }
  | { kind: "activity"; activityKey: string; mode?: DeliveryMode };

export interface ProgramDefinition {
  key: string;
  name: string;
  slots: Slot[];
  /** Modes a member may choose for this program. Hybrid requires a mode on every slot. */
  supportedModes?: readonly SessionMode[];
  sessionsWeek: number;
  sessionTarget: number;
  minutes: number;
  signatureActivityKey: string;
  needsScreen: boolean;
}

export interface MemberContext {
  profileId: string;
  language: string;
  hasScreen: boolean;
}

export interface Activity {
  key: string;
  area: Area;
  needsScreen: boolean;
  screenCapable?: boolean;
  voiceCapable?: boolean;
  isActive: boolean;
}

export interface ContentAsset {
  id: string;
  activityKey: string;
  kind: string;
  attributes: JsonObject;
  labels: Record<string, unknown>;
  isActive: boolean;
}

export interface ContentItem {
  id: string;
  activityKey: string;
  level: number;
  language: string | null;
  payload: JsonObject;
  contentVersion: string;
  isActive: boolean;
}

export interface SessionRecord {
  id: string;
  profileId: string;
  memberProgramId: string;
  programKey: string;
  mode: SessionMode;
  language: string;
  source: "program";
  clientResultId: string;
  startedAt: Date;
  completedAt: Date | null;
  abandoned: boolean;
}

export interface SessionStep {
  id: string;
  sessionId: string;
  stepIndex: number;
  activityKey: string;
  area: Area;
  level: number;
  /** Actual mode used for this slot; hybrid is stored on the parent session only. */
  mode?: DeliveryMode;
  contentItemId: string | null;
  contentVersion: string | null;
  rawResponse: unknown | null;
  accuracyPct: number | null;
  score: number | null;
  completed: boolean;
  createdAt: Date;
}

export interface AreaLevel {
  level: number;
  updatedAt: Date | null;
}

export interface StepPlan {
  activity: Activity;
  mode?: DeliveryMode;
  level: number;
  params: JsonObject;
  contentItem: ContentItem | null;
}

export interface SessionStepResult {
  session: SessionRecord;
  step: SessionStep;
  plan: StepPlan;
  /**
   * The assets the served payload references, resolved. A payload names them
   * by id only — `face_name_match` is a bare list of five `persona_ids` — so
   * without these a client is handed UUIDs and has nothing to render. The
   * alternative, letting it look the personas up in the legacy
   * `face_name_personas` table, would leave it straddling both paths and
   * reading content the engine did not serve.
   */
  assets: readonly ContentAsset[];
}

export interface ActivityRecency {
  activityKey: string;
  lastServedAt: Date | null;
}

export interface ContentServe {
  contentItemId: string;
  servedAt: Date;
}

export interface CompletedAreaStep {
  area: Area;
  accuracyPct: number | null;
  createdAt: Date;
}
