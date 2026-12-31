import { translate } from "@/i18n";
import { BRAIN_COACH_MAX_LEVEL, clampBrainCoachLevel } from "../shared/brainCoachProgression";
import type { LanguageCode } from "@/i18n/languages";
import { getGameHistory, getRecentGameHistory } from "./gameStorage";
import { getGameDefinition, getGameLevel, MEMORY_GAME_ORDER } from "./memoryGameRegistry";
import type {
  CognitiveDomain,
  GameResult,
  MemoryGameType,
  MemoryGameVariant,
  Recommendation,
  StoryDifficultyChoice,
  StoryThemeChoice,
  StoryThemeId,
} from "./types";
import { clampVisualMemoryLevel, VISUAL_MEMORY_MAX_LEVEL } from "./visualMemoryJourney";

const DOMAIN_ROTATION: CognitiveDomain[] = [
  "visual_memory",
  "working_memory",
  "episodic_memory",
  "associative_memory",
];

export const MEMORY_LEVEL_UP_ACCURACY = 80;
export const VISUAL_MEMORY_ROUNDS_TO_ADVANCE = 1;

export function applyStoryDifficultyChoice(adaptiveLevel: number, choice: StoryDifficultyChoice) {
  const offset = choice === "gentle" ? -1 : choice === "stretch" ? 1 : 0;
  return clampGameLevel(adaptiveLevel + offset, "story_recall");
}

function storyMetadata(result: GameResult) {
  const metadata = result.metadata ?? {};
  return {
    storyId: typeof metadata.storyId === "string" ? metadata.storyId : null,
    themeId: typeof metadata.themeId === "string" ? metadata.themeId as StoryThemeId : null,
    adaptiveBaseline: Number(metadata.adaptiveBaseline),
    scoringMode: typeof metadata.scoringMode === "string" ? metadata.scoringMode : "composite",
  };
}

function storyVariantMetadata(variant: MemoryGameVariant) {
  const payload = (variant.content.en ?? variant.content.es).payload;
  return {
    storyId: typeof payload.storyId === "string" ? payload.storyId : variant.id,
    themeId: typeof payload.themeId === "string" ? payload.themeId as StoryThemeId : null,
  };
}

export function pickStoryVariantForTheme(
  history: GameResult[],
  level: number,
  themeChoice: StoryThemeChoice,
  excludeStoryId?: string,
) {
  const variants = getGameLevel("story_recall", level).variants;
  const eligible = themeChoice === "surprise"
    ? variants
    : variants.filter((variant) => storyVariantMetadata(variant).themeId === themeChoice);
  const recentStoryIds = new Set(
    sortNewestFirst(history)
      .filter((result) => result.gameType === "story_recall")
      .map((result) => storyMetadata(result).storyId ?? result.variantId),
  );
  const candidates = eligible.filter((variant) => storyVariantMetadata(variant).storyId !== excludeStoryId);
  return candidates.find((variant) => !recentStoryIds.has(storyVariantMetadata(variant).storyId))
    ?? candidates[0]
    ?? eligible[0]
    ?? variants[0];
}

export type VisualMemoryLevelProgress = {
  completedRounds: number;
  roundsRequired: number;
  levelCompleted: boolean;
  advanced: boolean;
  nextLevel: number;
};

function getMaximumLevel(gameType?: MemoryGameType) {
  if (!gameType) return BRAIN_COACH_MAX_LEVEL;
  return getGameDefinition(gameType).levels.reduce((maximum, entry) => Math.max(maximum, entry.level), 1);
}

function clampGameLevel(level: number, gameType?: MemoryGameType) {
  return Math.min(getMaximumLevel(gameType), Math.max(1, Math.round(level)));
}

export function getRepeatLevelForResult(currentLevel: number, accuracy: number, gameType?: MemoryGameType) {
  return clampGameLevel(accuracy >= MEMORY_LEVEL_UP_ACCURACY ? currentLevel + 1 : currentLevel, gameType);
}

function getConsecutiveVisualMemoryRounds(history: GameResult[], level: number) {
  let rounds = 0;
  const visualMemoryHistory = sortNewestFirst(history).filter((entry) => entry.gameType === "memory_match");

  for (const entry of visualMemoryHistory) {
    if (entry.level !== level) break;
    rounds += 1;
    if (rounds >= VISUAL_MEMORY_ROUNDS_TO_ADVANCE) break;
  }

  return rounds;
}

export function getVisualMemoryLevelProgress(
  history: GameResult[],
  currentLevel: number,
): VisualMemoryLevelProgress {
  const level = clampVisualMemoryLevel(currentLevel);
  const completedRounds = Math.min(
    VISUAL_MEMORY_ROUNDS_TO_ADVANCE,
    getConsecutiveVisualMemoryRounds(history, level) + 1,
  );
  const levelCompleted = completedRounds >= VISUAL_MEMORY_ROUNDS_TO_ADVANCE;
  const advanced = levelCompleted && level < VISUAL_MEMORY_MAX_LEVEL;

  return {
    completedRounds,
    roundsRequired: VISUAL_MEMORY_ROUNDS_TO_ADVANCE,
    levelCompleted,
    advanced,
    nextLevel: advanced ? clampVisualMemoryLevel(level + 1) : level,
  };
}

function sortNewestFirst(results: GameResult[]) {
  return [...results].sort((a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime());
}

function getVariantThemeId(gameType: MemoryGameType, variantId?: string) {
  if (!variantId) return null;
  const variant = getGameDefinition(gameType).levels
    .flatMap((level) => level.variants)
    .find((entry) => entry.id === variantId);
  const content = variant?.content.en ?? variant?.content.es;
  return typeof content?.payload.themeId === "string" ? content.payload.themeId : null;
}

export function getRecommendedLevelForGame(history: GameResult[], gameType: MemoryGameType): number {
  if (gameType === "association_memory") history = history.filter(r => r.metadata?.roundVersion !== "connections_streak_v1");
  if (gameType === "number_memory") history = history.filter(r => r.metadata?.roundVersion !== "number_memory_forward_v1");
  const gameHistory = sortNewestFirst(history).filter((entry) => entry.gameType === gameType);
  if (gameHistory.length === 0) return 1;

  if (gameType === "memory_match") {
    const highestCompletedLevel = gameHistory.reduce(
      (highest, entry) => Math.max(highest, entry.level),
      1,
    );
    return clampVisualMemoryLevel(highestCompletedLevel + 1);
  }

  if (gameType === "story_recall" || gameType === "number_memory" ||
      gameType === "association_memory" || gameType === "routine_memory") {
    const maximum = getMaximumLevel(gameType);
    return gameHistory.reduce((highest, entry) => {
      if (!Number.isInteger(entry.level) || entry.level < 1 || entry.level > maximum) return highest;
      const story = storyMetadata(entry);
      // A voluntary stretch or gentle story does not move the saved baseline.
      const baseline = gameType === "story_recall" && Number.isInteger(story.adaptiveBaseline) &&
        story.adaptiveBaseline >= 1 && story.adaptiveBaseline <= maximum
        ? story.adaptiveBaseline : entry.level;
      const passed = entry.accuracy >= MEMORY_LEVEL_UP_ACCURACY &&
        (gameType !== "story_recall" || story.scoringMode === "composite") &&
        (gameType !== "number_memory" || (entry.metadata?.levelPassed ??
          (entry.metadata?.roundVersion !== "number_memory_v2")));
      return Math.max(highest, baseline, passed ? Math.min(maximum, entry.level + 1) : 1);
    }, 1);
  }

  const recent = gameHistory.slice(0, 3);
  const latestLevel = gameHistory[0].level;
  const averageAccuracy = recent.reduce((sum, entry) => sum + entry.accuracy, 0) / recent.length;

  if (averageAccuracy >= MEMORY_LEVEL_UP_ACCURACY) return clampGameLevel(latestLevel + 1, gameType);
  if (averageAccuracy < 50) return clampGameLevel(latestLevel - 1, gameType);
  return clampGameLevel(latestLevel, gameType);
}

function pickRandomVariant<T>(variants: T[], random: () => number): T | undefined {
  if (variants.length === 0) return undefined;
  const index = Math.min(variants.length - 1, Math.floor(Math.max(0, random()) * variants.length));
  return variants[index];
}

export function pickVariantForGame(history: GameResult[], gameType: MemoryGameType, level: number, random: () => number = Math.random) {
  const levelConfig = getGameLevel(gameType, level);
  const sameGameHistory = sortNewestFirst(history).filter((entry) => entry.gameType === gameType);
  const previousThemeId = getVariantThemeId(gameType, sameGameHistory[0]?.variantId);
  const recentCutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const recentVariantIds = new Set(
    history
      .filter((entry) => entry.gameType === gameType)
      .filter((entry) => new Date(entry.completedAt).getTime() >= recentCutoff)
      .flatMap((entry) => {
        const roundVariants = Array.isArray(entry.metadata?.wordRecallVariantIds)
          ? entry.metadata.wordRecallVariantIds.filter((value): value is string => typeof value === "string")
          : [];
        return [entry.variantId, ...roundVariants];
      }),
  );

  const freshThemeVariants = levelConfig.variants.filter((variant) => {
    const content = variant.content.en ?? variant.content.es;
    return content.payload.themeId !== previousThemeId;
  });
  const themeCandidates = freshThemeVariants.length > 0 ? freshThemeVariants : levelConfig.variants;
  const unusedVariants = themeCandidates.filter((variant) => !recentVariantIds.has(variant.id));

  return pickRandomVariant(unusedVariants.length > 0 ? unusedVariants : themeCandidates, random) ?? levelConfig.variants[0];
}

export function pickNextVariantForSameGame(
  history: GameResult[],
  gameType: MemoryGameType,
  level: number,
  excludeVariantId?: string,
  random: () => number = Math.random,
) {
  const levelConfig = getGameLevel(gameType, level);
  const recentCutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const sameGameHistory = sortNewestFirst(history).filter((entry) => entry.gameType === gameType);
  const recentVariantIds = new Set(
    sameGameHistory
      .filter((entry) => new Date(entry.completedAt).getTime() >= recentCutoff)
      .flatMap((entry) => {
        const roundVariants = Array.isArray(entry.metadata?.wordRecallVariantIds)
          ? entry.metadata.wordRecallVariantIds.filter((value): value is string => typeof value === "string")
          : [];
        return [entry.variantId, ...roundVariants];
      }),
  );

  const previousThemeId = getVariantThemeId(gameType, excludeVariantId ?? sameGameHistory[0]?.variantId);
  const availableVariants = levelConfig.variants.filter((variant) => variant.id !== excludeVariantId);
  const freshThemeVariants = availableVariants.filter((variant) => {
    const content = variant.content.en ?? variant.content.es;
    return content.payload.themeId !== previousThemeId;
  });
  const candidates = freshThemeVariants.length > 0 ? freshThemeVariants : availableVariants;
  const unusedRecentVariants = candidates.filter((variant) => !recentVariantIds.has(variant.id));
  const unusedRecentVariant = pickRandomVariant(unusedRecentVariants, random);
  if (unusedRecentVariant) return unusedRecentVariant;

  const lastPlayedAt = new Map<string, number>();
  sameGameHistory.forEach((entry) => {
    if (!lastPlayedAt.has(entry.variantId)) {
      lastPlayedAt.set(entry.variantId, new Date(entry.completedAt).getTime());
    }
  });

  const oldestPlayedAt = Math.min(...candidates.map((variant) => lastPlayedAt.get(variant.id) ?? 0));
  const leastRecentlyPlayed = candidates.filter((variant) => (lastPlayedAt.get(variant.id) ?? 0) === oldestPlayedAt);

  return pickRandomVariant(leastRecentlyPlayed, random) ?? levelConfig.variants[0];
}

function getNextDomain(lastDomain?: CognitiveDomain): CognitiveDomain {
  if (!lastDomain) return DOMAIN_ROTATION[0];

  const index = DOMAIN_ROTATION.indexOf(lastDomain);
  if (index === -1) return DOMAIN_ROTATION[0];
  return DOMAIN_ROTATION[(index + 1) % DOMAIN_ROTATION.length];
}

function buildReasonLabel(language: LanguageCode, gameType: MemoryGameType, hasHistory: boolean) {
  if (!hasHistory) {
    return translate(language, "recommendationReasons.beginner");
  }

  const definition = getGameDefinition(gameType);
  return translate(language, `recommendationReasons.${definition.cognitiveDomain}`);
}

export async function selectGamePlan(
  userId: string,
  gameType: MemoryGameType,
  language: LanguageCode,
): Promise<Recommendation> {
  const history = await getGameHistory(userId);
  const level = getRecommendedLevelForGame(history, gameType);
  const variant = pickVariantForGame(history, gameType, level);

  return {
    gameType,
    level,
    variantId: variant.id,
    reasonLabel: buildReasonLabel(language, gameType, history.length > 0),
  };
}

export async function selectNextVariantForSameGame(
  userId: string,
  gameType: MemoryGameType,
  language: LanguageCode,
  levelOverride?: number,
  excludeVariantId?: string,
): Promise<Recommendation> {
  const history = await getGameHistory(userId);
  const gameHistory = sortNewestFirst(history).filter((entry) => entry.gameType === gameType);
  const level = levelOverride ?? getRecommendedLevelForGame(history, gameType);
  const latestVariantId = excludeVariantId ?? gameHistory[0]?.variantId;
  const variant = pickNextVariantForSameGame(history, gameType, level, latestVariantId);

  return {
    gameType,
    level,
    variantId: variant.id,
    reasonLabel: buildReasonLabel(language, gameType, gameHistory.length > 0),
  };
}

export async function selectNextMemoryGame(userId: string, language: LanguageCode): Promise<Recommendation> {
  const history = await getGameHistory(userId);
  const recentHistory = await getRecentGameHistory(userId, 30);

  if (history.length === 0) {
    return selectGamePlan(userId, "memory_match", language);
  }

  const newest = sortNewestFirst(history)[0];
  const lastGameType = newest.gameType as MemoryGameType;
  const preferredDomain = getNextDomain(newest.cognitiveDomain as CognitiveDomain);

  const candidates = MEMORY_GAME_ORDER
    .filter((gameType) => gameType !== lastGameType)
    .map((gameType) => {
      const definition = getGameDefinition(gameType);
      const level = getRecommendedLevelForGame(history, gameType);
      const lastPlayed = history.find((entry) => entry.gameType === gameType);
      const recentCount = recentHistory.filter((entry) => entry.gameType === gameType).length;

      return {
        gameType,
        level,
        cognitiveDomain: definition.cognitiveDomain,
        lastPlayedAt: lastPlayed ? new Date(lastPlayed.completedAt).getTime() : 0,
        recentCount,
      };
    })
    .sort((a, b) => {
      const domainA = a.cognitiveDomain === preferredDomain ? 0 : 1;
      const domainB = b.cognitiveDomain === preferredDomain ? 0 : 1;
      if (domainA !== domainB) return domainA - domainB;
      if (a.recentCount !== b.recentCount) return a.recentCount - b.recentCount;
      return a.lastPlayedAt - b.lastPlayedAt;
    });

  const selected = candidates[0] ?? {
    gameType: "memory_match" as MemoryGameType,
    level: 1,
  };

  const variant = pickVariantForGame(history, selected.gameType, selected.level);

  return {
    gameType: selected.gameType,
    level: selected.level,
    variantId: variant.id,
    reasonLabel: buildReasonLabel(language, selected.gameType, true),
  };
}
