// Mirrors OS personal-baseline.mjs at ade7ace14. Descriptive practice feedback only.
// V2 retains its own source eligibility, identity boundary and storage.
import type { ExerciseResult, PracticeTrend } from "../../../shared/exerciseResults.js";

const DAY = 86400000;
export const policy = {
  version: "practice-baseline-v1", lookbackDays: 90, periodDays: 28, minimumSessions: 5,
  minimumDays: 3, recentSessions: 3, minimumRecentDays: 2, minimumChange: 0.15,
  variabilityMultiplier: 2, maximumBaselineSpread: 0.25, maximumGapDays: 30,
} as const;

type Observation = { time: number; accuracy: number };
const mean = (rows: Observation[]) => rows.reduce((total, x) => total + x.accuracy, 0) / rows.length;
const days = (rows: Observation[]) => new Set(rows.map(x => Math.floor(x.time / DAY))).size;

function compare(rows: Observation[], now: number): PracticeTrend {
  const base = { version: policy.version, sessions: rows.length };
  const perDay = new Map<number, number>();
  const first = rows.filter(({ time }) => {
    const day = Math.floor(time / DAY);
    const count = perDay.get(day) ?? 0;
    perDay.set(day, count + 1);
    return count < 2;
  }).slice(0, policy.minimumSessions);
  if (first.length < policy.minimumSessions || days(first) < policy.minimumDays)
    return { ...base, status: "building" };

  const average = mean(first);
  const spread = Math.sqrt(first.reduce((sum, x) => sum + (x.accuracy - average) ** 2, 0) / (first.length - 1));
  if (spread > policy.maximumBaselineSpread) return { ...base, status: "variable" };
  const end = first[first.length - 1].time;
  const recent = rows.filter(x => x.time > end && x.time >= now - policy.periodDays * DAY)
    .slice(-policy.recentSessions);
  if (!recent.length) return { ...base, status: "awaiting" };
  if (recent[0].time - end > policy.maximumGapDays * DAY) return { ...base, status: "stale" };

  const threshold = Math.max(policy.minimumChange, policy.variabilityMultiplier * spread);
  const direction = recent.map(x => x.accuracy - average >= threshold - 1e-9 ? 1 :
    average - x.accuracy >= threshold - 1e-9 ? -1 : 0);
  const changed = direction.filter(Boolean).length;
  const sustained = changed === policy.recentSessions && days(recent) >= policy.minimumRecentDays &&
    direction.every(x => x === direction[0]);
  const status = sustained ? (direction[0] > 0 ? "higher" : "lower") :
    changed === 1 ? "isolated" : changed > 1 ? "watch" :
    recent.length < policy.recentSessions ? "collecting" : "within";
  return { ...base, status, reference: average, recent: mean(recent), recentCount: recent.length };
}

export type Evidence = { key: string; correct: number; possible: number; time: number };
type Fact = { session: string; result: ExerciseResult; evidence?: Evidence };

// Never return grouping keys or identifiers. Aggregate matching steps within a
// session first, then compare only sessions with the same distribution of sizes.
export function attachTrends(facts: Fact[], now: number) {
  const sessions = new Map<string, { fact: Fact; evidence: Evidence }[]>();
  for (const fact of facts) {
    const e = fact.evidence;
    if (!e || !fact.result.level || !Number.isFinite(e.time) || e.time > now ||
        e.time < now - policy.lookbackDays * DAY || !Number.isSafeInteger(e.correct) ||
        !Number.isSafeInteger(e.possible) || e.possible <= 0 || e.correct < 0 || e.correct > e.possible) continue;
    const id = JSON.stringify([fact.session, e.key]);
    const items = sessions.get(id) ?? [];
    items.push({ fact, evidence: e });
    sessions.set(id, items);
  }
  const groups = new Map<string, (Observation & { fact: Fact })[]>();
  for (const items of sessions.values()) {
    const sizes = items.map(i => i.evidence.possible).sort((a,b) => a-b);
    const { fact, evidence } = items[items.length - 1];
    const key = JSON.stringify([evidence.key, sizes]);
    const group = groups.get(key) ?? [];
    const correct = items.reduce((sum, i) => sum + i.evidence.correct, 0);
    group.push({ fact, time: evidence.time, accuracy: correct / sizes.reduce((a,b) => a+b, 0) });
    groups.set(key, group);
  }
  for (const group of groups.values()) {
    group.sort((a,b) => a.time - b.time || a.fact.session.localeCompare(b.fact.session));
    group[group.length - 1].fact.result.trend = compare(group, now);
  }
}
