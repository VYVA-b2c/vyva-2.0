export type ExerciseMode = "touch" | "voice" | "mixed";
export type ExerciseResult = {
  activity: string;
  mode: ExerciseMode;
  at: string;
  level: number | null;
  metric: "points" | "percent" | "participation" | "unscored" | "pending";
  value: number | null;
  possible: number | null;
  accuracyPct?: number;
  incomplete?: true;
  // Only for equivalent rounds in separate sessions, never an overall score.
  trend?: PracticeTrend;
  previous?: { at: string; value: number };
};
export type ExerciseResults = { rows: ExerciseResult[]; truncated: boolean };

export type PracticeTrend = {
  version: "practice-baseline-v1";
  sessions: number;
  status: "building" | "variable" | "awaiting" | "stale" | "higher" | "lower" |
    "isolated" | "watch" | "collecting" | "within";
  reference?: number;
  recent?: number;
  recentCount?: number;
};
