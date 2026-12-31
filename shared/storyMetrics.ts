export function storyMetrics(params: { level: number; startedAt: number; questionCount: number; correctQuestionCount: number; retellScore: {covered_count:number;total_count:number;error:string|null} },now:number) {
  const choiceAccuracy = params.questionCount > 0 ? params.correctQuestionCount / params.questionCount : 1;
  const fallback = Boolean(params.retellScore.error);
  const retellAccuracy = params.retellScore.total_count > 0 ? params.retellScore.covered_count / params.retellScore.total_count : 0;
  const accuracy = Math.round((fallback ? choiceAccuracy : choiceAccuracy * 0.4 + retellAccuracy * 0.6) * 100);
  const mistakes = Math.max(0, params.questionCount - params.correctQuestionCount) + (fallback ? 0 : Math.max(0, params.retellScore.total_count - params.retellScore.covered_count));
  const durationSeconds = Math.max(1, Math.round((now - params.startedAt) / 1000));
  const score = Math.max(60, Math.round(accuracy + params.level * 12 - mistakes * 2 + Math.max(0, 45 - durationSeconds)));
  return { score, accuracy, mistakes, durationSeconds };
}
