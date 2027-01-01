// Version 2 applies only to new standalone Number Trails rounds.
export function trailScore(correct: number, total: number, elapsed: number | null,
  par: number, abandoned: boolean, errors: number) {
  const accuracy = total > 0 ? 100 * correct / (total + errors) : 0;
  const speed = !abandoned && elapsed && par
    ? Math.min(100, Math.max(0, 100 * (2 - elapsed / par))) : 0;
  return {
    nodes_correct: correct,
    nodes_total: total,
    completion_time_ms: elapsed,
    par_time_ms: par,
    accuracy_pct: Number(accuracy.toFixed(2)),
    speed_pct: Number(speed.toFixed(2)),
    combined_accuracy_pct: Number(((accuracy + speed) / 2).toFixed(2)),
    completed: !abandoned && correct === total,
    abandoned,
    score: abandoned ? 0 : Math.round(6 * accuracy + 4 * speed),
  };
}
