/**
 * Levels for photo and document checks. Anything unrecognised is "Unknown".
 * It must never become the reassuring level: a failed check would then read as
 * an all-clear for a real scam, hazard or wound.
 */
function levelNormalizer<const T extends readonly string[]>(levels: T) {
  return (value: unknown): T[number] | "Unknown" => {
    if (typeof value !== "string") return "Unknown";
    const normalized = value.trim().toLowerCase();
    return levels.find((level) => level.toLowerCase() === normalized) ?? "Unknown";
  };
}

export const normalizeScamRiskLevel = levelNormalizer(["Safe", "Suspicious", "Scam"]);
export const normalizeHomeRiskLevel = levelNormalizer(["Safe", "Low Risk", "High Risk"]);
export const normalizeWoundSeverity = levelNormalizer(["Minor", "Moderate", "Serious"]);
