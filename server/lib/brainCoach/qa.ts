const programme = "Memory support";
const cases = [
  { title: "Assigned programme", expected: programme, intent: "programme",
    facts: { programme, state: "assigned_plan", level: 2, scheduledFor: null } },
  ...[
    { activity: "remember later", level: 2, score: 2, maxScore: 3 },
    { activity: "word recall", level: 1, score: 50, maxScore: 100 },
  ].map(result => ({
    title: result.activity === "word recall" ? "Word Recall" : "Remember Later",
    expected: result.score + "/" + result.maxScore, intent: "result" as const,
    facts: { programme, mode: "touch", state: "latest_scored_activity", ...result },
  })),
] as const;

export function compare(expected: string, message: string) {
  const lower = message.toLowerCase();
  const values = Array.from(lower.matchAll(/\b(\d+)\s*(?:\/|out of|of)\s*(\d+)\b/g), m => m[1]+"/"+m[2]);
  if (/\b(no|not|never|incorrect|isn't|wasn't|can't|cannot)\b/.test(lower)) return "Review";
  if (expected === programme) {
    if (values.length || /\b(attention support|language practice|mixed cognitive practice)\b/.test(lower)) return "Review";
    return /\bmemory support\b/.test(lower) ? "Pass" : "Review";
  }
  if (!values.length) return "Review";
  return values.every(v => v === expected) ? "Pass" : "Fail";
}

export async function runComparison(ask: (intent: "programme" | "result", facts: object) => Promise<string>) {
  return Promise.all(cases.map(async ({ title, expected, intent, facts }) => {
    try {
      const message = await ask(intent, facts);
      return { title, expected, message, status: compare(expected, message) };
    } catch {
      return { title, expected, message: null, status: "Unavailable" };
    }
  }));
}
