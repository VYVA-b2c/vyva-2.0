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
  // Only for equivalent rounds in separate sessions, never an overall score.
  previous?: { at: string; value: number };
};
export type ExerciseResults = { rows: ExerciseResult[]; truncated: boolean };
