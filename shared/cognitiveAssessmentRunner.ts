export const COGNITIVE_ASSESSMENT_LANGUAGES = ["es", "de", "en", "fr", "pt"] as const;

export type CognitiveAssessmentLanguage = typeof COGNITIVE_ASSESSMENT_LANGUAGES[number];

export type CognitiveAssessmentRunnerTask = {
  id: string;
  displayOrder: number;
  label: string;
  domain: string;
  taskType: string;
  contentSource: "item_bank" | "rotation" | "static";
  expectedDurationSec: number;
  content: Record<string, unknown>;
  itemBankId?: string | null;
  itemBankIds?: string[];
  rotationFormId?: string | null;
};

export type CognitiveAssessmentRunnerSession = {
  sessionId: string;
  startedAt: string | null;
  completedAt: string | null;
  language: CognitiveAssessmentLanguage;
  inputMode: "wizard";
  tasks: CognitiveAssessmentRunnerTask[];
  completedTaskIds: string[];
};

export type CognitiveAssessmentStartSessionResponse = {
  session: CognitiveAssessmentRunnerSession;
};

export type CognitiveAssessmentLoadSessionResponse = {
  session: CognitiveAssessmentRunnerSession | null;
};

export type CognitiveAssessmentSaveResponseRequest = {
  taskDefinitionId: string;
  responseData: Record<string, unknown>;
  itemBankId?: string | null;
  rotationFormId?: string | null;
};

export type CognitiveAssessmentSaveResponseResponse = {
  saved: true;
  completedTaskIds: string[];
};

export type CognitiveAssessmentDigitSpanDirection = "forward" | "backward";

export type CognitiveAssessmentDigitSpanSummary = {
  longestSpanForward: number;
  longestSpanBackward: number;
  answeredTrials: number;
};

export type CognitiveAssessmentDigitSpanTrial = {
  id: string;
  direction: CognitiveAssessmentDigitSpanDirection;
  length: number;
  sequence: string;
};

export type CognitiveAssessmentDigitSpanCurrentResponse = {
  complete: boolean;
  trial: CognitiveAssessmentDigitSpanTrial | null;
  summary: CognitiveAssessmentDigitSpanSummary;
};

export type CognitiveAssessmentDigitSpanAnswerRequest = {
  trialId: string;
  /** Raw digits only. The server scores immediately and never stores them. */
  answer: string;
};

export type CognitiveAssessmentDigitSpanAnswerResponse = {
  accepted: boolean;
  alreadyAnswered: boolean;
  correct: boolean;
  complete: boolean;
  summary: CognitiveAssessmentDigitSpanSummary;
};

export type CognitiveAssessmentCompleteSessionResponse = {
  sessionId: string;
  reportUrl: string;
};

export type CognitiveAssessmentAbandonSessionRequest = {
  /**
   * The task the member was on when they left. Optional: recording that a
   * check-in was abandoned matters more than knowing where, so a caller that
   * cannot name the task still reports the abandonment.
   */
  taskDefinitionId?: string | null;
};

export type CognitiveAssessmentAbandonSessionResponse = {
  sessionId: string;
  /**
   * The task now recorded against the session. It is the FIRST one reported,
   * not the one in this request, because a session is abandoned once and later
   * calls are repeats of the same exit.
   */
  abandonTaskId: string | null;
};
