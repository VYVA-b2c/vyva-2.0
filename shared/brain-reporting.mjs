/** Brain Coach reporting v1. No persistence or identity resolution in this module. */
export const REPORT_VERSION = 'brain-report/1';
export const participationOnly = activity => activity === 'curious_minds' || activity === 'scent_memory';
export const noPerformance = activity => participationOnly(activity) ||
  ['voice_practice', 'breath_garden', 'relax_breathe'].includes(activity);
export const synthetic = row => [row, row?.metadata, row?.result_json].some(source =>
  ['syntheticFixture', 'synthetic', 'is_synthetic', 'isSynthetic'].some(key =>
    [true, 'true', 1].includes(source?.[key])));

export function resultMode(mode) {
  if (mode === 'audio' || mode === 'voice') return 'voice';
  if (mode === 'screen' || mode === 'touch') return 'touch';
  return null; // Dual is an occurrence with separate results.
}

export function evidenceKind(row) {
  if (synthetic(row)) return 'excluded';
  if (participationOnly(row.activity) || row.reporting === 'participation') return 'participation';
  if (!row.activity || noPerformance(row.activity) || !resultMode(row.mode) ||
      !['confirmed', 'answered', 'scored'].includes(row.status) ||
      !Number.isFinite(row.correct) || !Number.isFinite(row.possible) ||
      row.possible <= 0 || row.correct < 0 || row.correct > row.possible) return 'unscored';
  return 'scored';
}

// Only normalized, activity-level facts cross the local adapter boundary.
export function reportFact(row) {
  const kind = evidenceKind(row);
  if (kind === 'excluded') return null;
  const scored = kind === 'scored';
  return { version: REPORT_VERSION, activity: row.activity, mode: resultMode(row.mode),
    kind, status: row.status, level: scored ? row.level ?? null : null,
    correct: scored ? row.correct : null, possible: scored ? row.possible : null };
}
