import { randomUUID } from "node:crypto";
import { scoreStep } from "./core/scoring/index.js";
import { redactPayload } from "./publicPayload.js";
import { generate, locales, touchKeys, voiceKeys } from "./replenish.mjs";
import { voiceMinutes } from "./spokenCalls.mjs";

const touchMinutes = {
  face_name_match: 4, remember_later: 4, memory_match: 3, word_recall: 3,
  sequence_memory: 3, dual_task_walk: 3, listen_closely: 2, number_trails: 3, category_sort: 4,
};
export const scheduledPlayPurpose = "vyva_demo_brain_play_v1";
export const scheduledReportPurpose = "vyva_demo_brain_report_v1";
export const scheduledReportPrefix = "bc0411ee33bb";
export const scheduledReportToken = /^bc0411ee33bb[a-f0-9]{52}$/;
export const assetActivities = ["face_name_match", "category_sort"];

export function scheduledActivities(plan) {
  if (plan.channel === "phone" && plan.mode === "voice") return [];
  return plan.games.filter(activity => touchKeys.includes(activity) ||
    (plan.channel === "whatsapp" && voiceKeys.includes(activity))).map(activity => {
    const spoken = voiceKeys.includes(activity);
    return { activity, level: spoken ? plan.voiceLevel : plan.touchLevel, spoken };
  });
}

export function scheduledPreview(plan, activities) {
  return {
    language: plan.language,
    date: new Date(plan.occurrence ?? plan.expires - 3600000).toISOString(),
    activities,
    estimatedMinutes: activities.reduce((sum, { activity, spoken }) =>
      sum + (spoken ? voiceMinutes[activity] : touchMinutes[activity]), 0),
  };
}

function regenerate(play, step) {
  const locale = locales.find(value => value.startsWith(play.language + "-"));
  const pools = Object.fromEntries(assetActivities.map(activity => [activity,
    play.assets.filter(asset => asset.activity_key === activity).map(asset => asset.id)]));
  const item = generate(step.activity, step.level, locale, play.session, pools);
  const ids = item.payload?.persona_ids || item.payload?.card_ids || [];
  const assets = play.assets.filter(asset => asset.activity_key === step.activity && ids.includes(asset.id));
  // Match the existing game's default timing when no level parameters were served.
  const params = step.activity === "listen_closely" ? { response_window_ms: 1600 }
    : step.activity === "number_trails" ? { par_time_seconds: 30 } : {};
  return { item, assets, params };
}

export function scheduledSteps(play) {
  return play.activities.map((step, index) => {
    const { item, assets, params } = regenerate(play, step);
    if (step.spoken) {
      const a = item.key;
      return {
        prompt: [item.prompt, ...(a.details || []).map(detail => detail.question)].join(" "),
        answer: a.primary ?? a.number ?? a.count ?? a.sequence?.join(" ") ??
          a.details?.map(detail => detail.question + " " + detail.variants[0]).join(" "),
      };
    }
    return {
      step_index: index, activity_key: step.activity, area: "brain", level: step.level,
      params, completed: false,
      content: { id: randomUUID(), language: play.language, content_version: "bank19",
        payload: redactPayload(step.activity, item.payload) },
      assets,
    };
  });
}

export function scheduledMark(play, step, { skipped, raw }) {
  const { activity, level } = step;
  if (skipped || step.spoken) return { activity, level, status: skipped ? "skipped" : "unscored" };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
  const responseFields = {
    face_name_match: ["picks"], remember_later: ["ongoing_taps", "intention_fires"],
    memory_match: ["reveals"], word_recall: ["selected_words"], sequence_memory: ["taps"],
    dual_task_walk: ["serial_answers", "match_taps"], listen_closely: ["taps_ms"],
    number_trails: ["taps"], category_sort: ["choices"],
  };
  if (!responseFields[activity]?.every(field => Array.isArray(raw[field]))) return;
  const { item, assets, params } = regenerate(play, step);
  const result = scoreStep({ activityKey: activity, payload: item.payload, assets, params,
    language: play.language, raw });
  if (result.accuracyPct === null) return;
  const points = activity === "remember_later" || activity === "listen_closely"
    ? result.score ?? result.accuracyPct : result.accuracyPct;
  return { activity, level, status: "scored", correct: points, possible: 100 };
}

export const reportRows = marks => marks.filter(mark => mark.status === "scored")
  .map(({ activity, level, correct, possible }) => ({ activity, level, correct, possible }));
