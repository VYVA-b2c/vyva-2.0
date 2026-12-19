import type { BrainCoachStorage } from "../storage/interface.js";
import type { Area } from "./types.js";

export const LEVELLER_CONFIG = Object.freeze({
  // Provisional thresholds: these are informed guesses without member outcome data.
  accuracyToLevelUpPct: 85,
  accuracyToLevelDownPct: 50,
  sampleSize: 4,
  cooldownMs: 7 * 24 * 60 * 60 * 1000,
});

export interface LevelChange {
  area: Area;
  previousLevel: number;
  level: number;
  meanAccuracyPct: number;
  changed: boolean;
  reason: "insufficient_data" | "cooldown" | "held" | "levelled_up" | "levelled_down";
}

export class Leveller {
  constructor(private readonly storage: BrainCoachStorage) {}

  async evaluate(profileId: string, areas: Iterable<Area>, now = new Date()): Promise<LevelChange[]> {
    const changes: LevelChange[] = [];
    for (const area of new Set(areas)) {
      const [recent, current] = await Promise.all([
        this.storage.getLastCompletedSteps(profileId, area, LEVELLER_CONFIG.sampleSize),
        this.storage.getAreaLevel(profileId, area),
      ]);
      if (recent.length < LEVELLER_CONFIG.sampleSize || recent.some(({accuracyPct:v}) => v === null || !Number.isFinite(v) || v < 0 || v > 100)) {
        changes.push({
          area, previousLevel: current.level, level: current.level, meanAccuracyPct: this.mean(recent),
          changed: false, reason: "insufficient_data",
        });
        continue;
      }
      const meanAccuracyPct = this.mean(recent);
      if (current.updatedAt && now.getTime() - current.updatedAt.getTime() < LEVELLER_CONFIG.cooldownMs) {
        changes.push({ area, previousLevel: current.level, level: current.level, meanAccuracyPct, changed: false, reason: "cooldown" });
        continue;
      }
      let level = current.level;
      let reason: LevelChange["reason"] = "held";
      if (meanAccuracyPct >= LEVELLER_CONFIG.accuracyToLevelUpPct && level < 5) {
        level += 1;
        reason = "levelled_up";
      } else if (meanAccuracyPct <= LEVELLER_CONFIG.accuracyToLevelDownPct && level > 1) {
        level -= 1;
        reason = "levelled_down";
      }
      const changed = level !== current.level;
      if (changed) await this.storage.setAreaLevel(profileId, area, level);
      changes.push({ area, previousLevel: current.level, level, meanAccuracyPct, changed, reason });
    }
    return changes;
  }

  private mean(steps: Array<{ accuracyPct: number | null }>): number {
    const scored = steps.flatMap((step) => step.accuracyPct === null ? [] : [step.accuracyPct]);
    if (!scored.length) return 0;
    return scored.reduce((total, accuracy) => total + accuracy, 0) / scored.length;
  }
}
