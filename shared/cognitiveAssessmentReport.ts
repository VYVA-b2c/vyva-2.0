export type CognitiveAssessmentTaskSummary = {
  taskId: string;
  label: string;
  domain: string;
  status: "completed" | "started";
  detail: string;
  scoreLabel?: string | null;
};

export type CognitiveAssessmentReport = {
  sessionId: string;
  startedAt: string | null;
  completedAt: string | null;
  language: string;
  inputMode: string;
  tasksCompleted: number;
  totalTasks: number;
  overview: string;
  trend: string;
  sections: CognitiveAssessmentTaskSummary[];
  recommendations: string[];
  disclaimer: string;
};

export type CognitiveAssessmentHistoryItem = {
  sessionId: string;
  completedAt: string | null;
  language: string;
  inputMode: string;
  tasksCompleted: number;
  totalTasks: number;
  overview: string;
};

export type CognitiveAssessmentHistoryInsight = {
  sessionId: string;
  completionPercent: number;
  completedSteps: number;
  totalSteps: number;
  thinkingDomainCount: number;
  biggestChangeLabel: string;
  contextLabel: string;
  comparisonLabel: string;
};

export type CognitiveAssessmentTrendPoint = {
  sessionId: string;
  completedAt: string | null;
  completionPercent: number;
  completedSteps: number;
  totalSteps: number;
  domainCount: number;
};

export type CognitiveAssessmentDomainTrendDirection = "up" | "down" | "flat" | "new" | "none";

export type CognitiveAssessmentDomainTrend = {
  domainId: string;
  label: string;
  latestRawValue: number | null;
  previousRawValue: number | null;
  direction: CognitiveAssessmentDomainTrendDirection;
  valueLabel: string;
};

export type CognitiveAssessmentDomainTrendPoint = {
  sessionId: string;
  completedAt: string | null;
  rawValue: number | null;
  valueLabel: string;
};

export type CognitiveAssessmentDomainTrendSeries = {
  domainId: string;
  label: string;
  points: CognitiveAssessmentDomainTrendPoint[];
};

export type CognitiveAssessmentTaskSignal = {
  taskId: string;
  label: string;
  domain: string;
  kind: "score" | "count" | "saved";
  rawValue: number | null;
  maxValue?: number | null;
  valueLabel: string;
};

/**
 * `context` is the state between having no range and having one solid enough to
 * read a deviation from: the range is shown as a fact, with no claim about
 * where the latest check sits in it. See `MIN_PRIORS_FOR_DIRECTION` in
 * `server/lib/cognitiveAssessmentTrends.ts` for why that gap exists and how
 * wide it is.
 */
export type CognitiveAssessmentBaselineBandStatus =
  | "usual"
  | "above"
  | "below"
  | "context"
  | "building"
  | "not_checked";

export type CognitiveAssessmentBaselineBand = {
  domainId: string;
  label: string;
  status: CognitiveAssessmentBaselineBandStatus;
  valueLabel: string;
  rangeLabel: string;
  detail: string;
  sampleSize: number;
};

export type CognitiveAssessmentCheckQualityStatus = "good" | "partial" | "building";

export type CognitiveAssessmentCheckQuality = {
  status: CognitiveAssessmentCheckQualityStatus;
  label: string;
  detail: string;
  factors: string[];
};

export type CognitiveAssessmentContextInsightTone = "steady" | "changed" | "building";

export type CognitiveAssessmentContextInsight = {
  tone: CognitiveAssessmentContextInsightTone;
  label: string;
  detail: string;
  relatedSignals: string[];
};

export type CognitiveAssessmentLatestReportResponse = {
  report: CognitiveAssessmentReport | null;
};

export type CognitiveAssessmentHistoryResponse = {
  /**
   * The check-in this payload is computed as of, echoed back from the request's
   * `asOf`. Null means "as of now", the only thing this endpoint used to mean.
   *
   * A saved report must compare itself against the checks that preceded IT, not
   * against every check since. The echo is what lets the caller prove it got
   * the cut it asked for: a server that ignored `asOf` answers with null, and
   * the caller can then decline to draw trends rather than draw the wrong ones.
   */
  asOfSessionId: string | null;
  history: CognitiveAssessmentHistoryItem[];
  historyInsights: CognitiveAssessmentHistoryInsight[];
  trendPoints: CognitiveAssessmentTrendPoint[];
  domainTrends: CognitiveAssessmentDomainTrend[];
  domainTrendSeries: CognitiveAssessmentDomainTrendSeries[];
  taskSignals: CognitiveAssessmentTaskSignal[];
  baselineBands: CognitiveAssessmentBaselineBand[];
  checkQuality: CognitiveAssessmentCheckQuality;
  contextInsight: CognitiveAssessmentContextInsight;
};
