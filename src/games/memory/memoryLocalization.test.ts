import { expect, it } from "vitest";
import { translate } from "@/i18n";
import { BRAIN_COACH_LEVEL_BANDS } from "../shared/brainCoachProgression";
import { getRememberLaterResultMessage } from "../RememberLater";

it.each(["en", "es", "de", "fr", "it", "pt"] as const)("uses localized Memory prompts and level targets in %s", (language) => {
  const hints = ["readStoryHint", "quizHint", "retellHint", "startRecall"].map(key => "storyRecall." + key);
  const bands = BRAIN_COACH_LEVEL_BANDS.map(band => "brainCoach.progression.bands." + band.id);
  for (const key of [...hints, ...bands]) {
    const text = translate(language, key);
    expect(text).not.toBe(key);
    if (language !== "en") expect(text).not.toBe(translate("en", key));
  }

  const target = translate(language, "games.rememberLater.resultSummaries.counted1", undefined, {
    level: 7, nextLevel: 8, count: 2,
  });
  expect(target).toContain("8");
  expect(target).not.toMatch(/7|[{}]/);

  const message = getRememberLaterResultMessage({
    t: translate.bind(null, language),
    result: { difficulty_tier: 20, score: 1000, pm_hits: 1 },
    resultCountsForLevel: true,
    resultToneHit: true,
    promotedThisRound: false,
    progressWins: 1,
    progressWinsNeeded: 2,
    nextTier: 20,
    nextTierBand: BRAIN_COACH_LEVEL_BANDS[3],
    completedMilestone: null,
  });
  expect(message.summary).toBe(translate(language, "games.rememberLater.progressCount", undefined, { count: 1 }));
});
