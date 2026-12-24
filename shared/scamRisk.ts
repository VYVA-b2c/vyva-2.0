export const SCAM_RISK_LEVELS = ["Safe", "Suspicious", "Scam", "Unknown"] as const;
export type ScamRiskLevel = typeof SCAM_RISK_LEVELS[number];

/**
 * Anything that is not a recognised level is "Unknown". It must never become
 * "Safe": a failed check would then read as an all-clear for a real scam.
 */
export function normalizeScamRiskLevel(value: unknown): ScamRiskLevel {
  if (typeof value !== "string") return "Unknown";
  const normalized = value.trim().toLowerCase();
  return SCAM_RISK_LEVELS.find((level) => level.toLowerCase() === normalized) ?? "Unknown";
}
