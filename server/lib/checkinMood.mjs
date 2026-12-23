import { protect, reveal, purpose } from "./publicCheckin.mjs";
const day = 86400000;
export function label(score) {
  if (
    !Number.isInteger(score?.num_scored_user_turns) ||
    score.num_scored_user_turns < 4
  )
    return;
  const { overall_label: l, overall_frustration_score: f } = score;
  if (
    typeof l !== "string" ||
    !["positive", "negative", "neutral", "mixed"].includes(l.toLowerCase())
  )
    return;
  return Number.isFinite(f) && f >= 0.7 && f <= 1
    ? "frustrated"
    : l.toLowerCase() === "negative"
      ? "low"
      : "usual";
}
export function approach(rows, fresh, now) {
  const last = rows
    .filter((x) => x.date >= now - 14 * day && x.date <= now)
    .slice(-3);
  if (last.filter((x) => x.label === "frustrated").length >= 2) return "brief";
  if (last.filter((x) => x.label !== "usual").length >= 2) return "gentle";
  return fresh && last.length && last.at(-1).label !== "usual"
    ? "gentle"
    : "usual";
}
export function recent(p, key, now) {
  try {
    return JSON.parse(reveal(key, p.moodData)).filter(
      (x) => x.date > now - 30 * day,
    );
  } catch {
    return [];
  }
}
// No provider adapter pending separate read authorization.
export async function recordMood(db, key, id, c, read, now = Date.now()) {
  if (!read || process.env.CHECKIN_MOOD_ENABLED !== "true") return;
  const query =
    "select metadata from communications_log where id=$1 and purpose=$2 and metadata->>'conversation'=$3 and metadata->>'phase'='active' and metadata->>'outcome'='done' and metadata->>'mood'='true' and metadata->>'moodDone' is distinct from $3";
  const p = (await db.query(query, [id, purpose, c])).rows[0]?.metadata;
  if (!p) return;
  const value = label(await read(c));
  if (!value) return;
  const data = [...recent(p, key, now), { date: now, label: value }].slice(-3);
  await db.query(
    "update communications_log set metadata=metadata||$3::jsonb where id=$1 and metadata=$2::jsonb",
    [
      id,
      JSON.stringify(p),
      JSON.stringify({
        moodDone: c,
        moodData: protect(key, JSON.stringify(data)),
        moodFresh: true,
      }),
    ],
  );
}
export async function purgeMood(db, key, now = Date.now()) {
  const { rows } = await db.query(
    "select id,metadata from communications_log where purpose=$1 and metadata ? 'moodData'",
    [purpose],
  );
  for (const { id, metadata: p } of rows) {
    const data = recent(p, key, now);
    if (data.length === JSON.parse(reveal(key, p.moodData)).length) continue;
    await db.query(
      "update communications_log set metadata=(metadata-'moodData')||$3::jsonb where id=$1 and metadata=$2::jsonb",
      [
        id,
        JSON.stringify(p),
        JSON.stringify(
          data.length ? { moodData: protect(key, JSON.stringify(data)) } : {},
        ),
      ],
    );
  }
}
