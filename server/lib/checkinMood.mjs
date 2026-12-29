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

export async function recordMood(db, key, id, c, read, now = Date.now()) {
  if (!read || process.env.CHECKIN_MOOD_ENABLED !== "true") return;
  const query =
    "select metadata from communications_log where id=$1 and purpose=$2 and metadata->>'conversation'=$3 and metadata->>'phase'='active' and metadata->>'outcome'='done' and metadata->>'mood'='true' and metadata->>'moodDone' is distinct from $3";
  const p = (await db.query(query, [id, purpose, c])).rows[0]?.metadata;
  if (!p) return;
  const value = label(await read(c, p.claim));
  if (!value) return;
  const data = [
    ...recent(p, key, now),
    { date: p.claim ?? now, label: value },
  ].slice(-3);
  await db.query(
    "update communications_log set metadata=(metadata-'tonePending')||$3::jsonb where id=$1 and metadata=$2::jsonb",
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

// Run after dispatch. Only read existing scores, excluding summaries.
// A missing result remains eligible for a bounded window. Do not start analysis.
export async function collectTone(
  db,
  key,
  agent,
  apiKey,
  request = fetch,
  now = Date.now(),
) {
  if (
    !apiKey ||
    process.env.CHECKIN_MOOD_ENABLED !== "true" ||
    process.env.CHECKIN_MEMORY_ENABLED !== "true"
  )
    return;
  const { rows } = await db.query(
    `select id,metadata->>'conversation' as cid from communications_log where purpose=$1
 and metadata->>'phase'='active' and metadata->>'outcome'='done' and metadata->>'consent'='true'
 and metadata->>'mood'='true' and metadata->>'memoryPaused' is distinct from 'true'
 and metadata->>'forget' is distinct from 'true' and metadata->>'tonePending'=metadata->>'conversation'
 and (metadata->>'claim')::bigint between $2 and $3 order by metadata->>'claim' limit 12`,
    [purpose, now - 3600000, now],
  );
  const signal = AbortSignal.timeout(3000);
  await Promise.all(
    rows.map(({ id, cid }) =>
      recordMood(
        db,
        key,
        id,
        cid,
        async (c, claim) => {
          const params = new URLSearchParams({
            agent_id: agent,
            summary_mode: "exclude",
            page_size: "100",
            call_start_after_unix: String(Math.floor(claim / 1000) - 30),
            call_start_before_unix: String(Math.floor(claim / 1000) + 180),
          });
          const response = await request(
            "https://api.elevenlabs.io/v1/convai/conversations?" + params,
            { headers: { "xi-api-key": apiKey }, signal, redirect: "error" },
          );
          if (!response.ok) return;
          const data = await response.json();
          const hits = data.conversations.filter(
            (row) =>
              row.agent_id === agent &&
              row.conversation_id === c &&
              row.status === "done" &&
              row.direction === "outbound",
          );
          if (hits.length === 1) return hits[0].sentiment_analysis;
        },
        now,
      ).catch(() => undefined),
    ),
  );
}
