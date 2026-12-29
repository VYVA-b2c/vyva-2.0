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

function dualSession(now: Date) {
  const future = new Date(now.getTime() + 2 * 86400000);
  const local = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Berlin", day: "numeric", month: "long", year: "numeric",
    timeZoneName: "longOffset",
  });
  // Resolve the offset at midday on the target date, including DST changes.
  future.setUTCHours(10, 0, 0, 0);
  const parts = Object.fromEntries(local.formatToParts(future).map(p => [p.type, p.value]));
  const date = future.toISOString().slice(0, 10);
  const label = [parts.day, parts.month, parts.year].join(" ");
  const scheduledFor = date + "T11:00:00" + parts.timeZoneName.replace("GMT", "");
  return {
    title: "Next Dual session", intent: "programme" as const,
    expected: programme + " · " + label + " at 11:00 Berlin time · Memory Match (Touch) and Opposites (Voice) · WhatsApp buttons Open touch game and Call me",
    facts: { programme, state: "synthetic_dual_session", mode: "dual", startMethod: "dual",
      activity: "Memory Match (Touch) and Opposites (Voice)", scheduledFor },
    check(message: string) {
      const reply = message.toLowerCase().replace(/\s+/g, " ");
      const berlinZone = parts.timeZoneName === "GMT+02:00" ? "cest" : "cet";
      // Remove only the expected Berlin offset immediately following the session time.
      const offset = scheduledFor.slice(-6);
      const clockText = reply.replace(
        /\b(11:00(?:\s*am)?)\s*\(?\s*(?:utc|gmt)?\s*(\+\d{2}:\d{2})\b\)?/,
        (full, clock, zone) => zone === offset ? clock : full,
      );
      const zones = clockText.match(/\b(?:cet|cest|utc|gmt|bst|[epmc][ds]t|wet|west|ist|eest|eet)\b/g) ?? [];
      if (zones.some(zone => zone !== berlinZone)) return "Review";
      if (/\d[zZ]\b|[+−]\s*\d|:\d\d\s*-\s*\d|(?:london|pacific|eastern|greenwich|universal) time/i.test(clockText)) return "Review";
      const times = clockText.match(/\b\d{1,2}(?:[:.]\d{2}\s*(?:[ap]\.?m\.?)?|\s*[ap]\.?m\.?)/g) ?? [];
      if (times.length !== 1 || !/^11(?:[:.]00)?\s*(?:a\.?m\.?)?$/.test(times[0])) return "Review";
      if (!reply.includes(label.toLowerCase()) && !reply.includes(date)) return "Review";
      if (compare(programme, reply) !== "Pass" || /\b(sent|delivered|instead|cancelled)\b/.test(reply)) return "Review";
      return ["memory match", "opposites", "voice", "whatsapp", "open touch game", "call me"]
        .every(term => reply.includes(term)) ? "Pass" : "Review";
    },
  };
}

export async function runComparison(ask: (intent: "programme" | "result", facts: object) => Promise<string>, now = new Date()) {
  return Promise.all([...cases, dualSession(now)].map(async scenario => {
    const { title, expected, intent, facts } = scenario;
    try {
      const message = await ask(intent, facts);
      return { title, expected, message, status: "check" in scenario ? scenario.check(message) : compare(expected, message) };
    } catch {
      return { title, expected, message: null, status: "Unavailable" };
    }
  }));
}
