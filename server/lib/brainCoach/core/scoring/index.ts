import type { ContentAsset, JsonObject } from "../types.js";
import { scoreCategorySort } from "./categorySort.js";
import { scoreDualTaskWalk } from "./dualTaskWalk.js";
import { scoreFaceNameMatch } from "./faceNameMatch.js";
import { scoreListenClosely } from "./listenClosely.js";
import { scoreMemoryMatch, scoreSequenceMemory, scoreWordRecall } from "./memoryGames.js";
import { scoreNumberTrails } from "./numberTrails.js";
import { scoreRememberLater } from "./rememberLater.js";
import { unscoreable } from "./types.js";
import type { ActivityScorer, ScoreResult } from "./types.js";

export type { ActivityScorer, ScoreInput, ScoreResult } from "./types.js";

/**
 * Adding an activity is one file and one line here.
 *
 * All five scored activities of the two runnable programs are present, which
 * is not what phase 2b was first scoped to. Memory and Focus has an
 * `area:focus` slot, and focus holds three activities — the slot filler picks
 * whichever is least recently played, so scoring only `number_trails` left
 * every session with a null-accuracy step whenever it chose one of the others.
 * Category Sort is also server-scored before its controlled Thinking pilot is
 * runnable; its client sends card choices, never verdicts or summary scores.
 */
export const ACTIVITY_SCORERS: Readonly<Record<string, ActivityScorer>> = {
  face_name_match: scoreFaceNameMatch,
  remember_later: scoreRememberLater,
  number_trails: scoreNumberTrails,
  dual_task_walk: scoreDualTaskWalk,
  listen_closely: scoreListenClosely,
  memory_match: scoreMemoryMatch,
  word_recall: scoreWordRecall,
  sequence_memory: scoreSequenceMemory,
  category_sort: scoreCategorySort,
};

/**
 * Activities that are played but not graded. `breath_garden` is
 * `engagement_metadata`: a member who "fails" at breathing has been failed by
 * the design. These store a null accuracy, never a client-supplied number.
 */
export const UNSCORED_ACTIVITIES: ReadonlySet<string> = new Set([
  "breath_garden",
  "scent_memory",
  "curious_minds",
  "opinion_circle",
]);

export function hasScorer(activityKey: string): boolean {
  return activityKey in ACTIVITY_SCORERS;
}

/**
 * The single entry point the session runner uses.
 *
 * An activity with no scorer yet returns null rather than falling back to
 * anything in `raw`. That is deliberate: until an activity is scored
 * server-side from its served content, it has no trustworthy accuracy, and a
 * null is honest where a client-reported number is not. The leveller skips
 * nulls, so an unscored step cannot move a member's level.
 */
export function scoreStep(args: {
  activityKey: string;
  payload: JsonObject | null;
  assets: readonly ContentAsset[];
  params?: JsonObject;
  language: string;
  raw: unknown;
}): ScoreResult {
  const { activityKey, payload, assets, params, language, raw } = args;
  if (UNSCORED_ACTIVITIES.has(activityKey)) {
    return { accuracyPct: null, score: null };
  }
  const scorer = ACTIVITY_SCORERS[activityKey];
  if (!scorer) return unscoreable(`no server-side scorer for ${activityKey}`);
  if (!payload) return unscoreable("step has no served content item to score against");
  return scorer({ payload, assets, params: params ?? {}, language }, raw);
}
