// Promote reviewed voice-practice editorial items into the engine (bc_content_items).
// The engine resolves content through pointer rows: payload.editorial_item_id -> bc_editorial.voice_practice_items.
//
//   promote   inserts INACTIVE pointer rows for every editorial item not yet pointed at (safe to re-run)
//   activate  flips pointers live: --activity <key> --locale <en-GB> --limit <n> --reviewer <name>
//             Run only after a human has reviewed those items. Stamps reviewed_at/reviewed_by.
//   status    counts per activity/locale: pointers, active, reviewed
//
// Usage: DATABASE_URL=... npx tsx scripts/bc-promote-editorial.ts <promote|activate|status> [flags]
import pg from "pg";

const LANG: Record<string, string> = { "en-GB": "en", "de-DE": "de", "es-ES": "es", "fr-FR": "fr", "pt-PT": "pt" };
const [mode = "status", ...rest] = process.argv.slice(2);
const flag = (n: string) => { const i = rest.indexOf(`--${n}`); return i >= 0 ? rest[i + 1] : undefined; };
if (!process.env.DATABASE_URL) throw Error("DATABASE_URL is not set");
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });

try {
  if (mode === "promote") {
    const r = await pool.query(
      `insert into public.bc_content_items (activity_key, level, language, payload, is_active, content_version)
       select i.activity_key, coalesce(i.engine_level,1), ($1::jsonb ->> i.locale), jsonb_build_object('editorial_item_id', i.id), false, i.version
       from bc_editorial.voice_practice_items i
       join public.bc_activities a on a.key = i.activity_key
       where i.engine_level between 1 and 5 and ($1::jsonb ->> i.locale) is not null
         and not exists (select 1 from public.bc_content_items c where c.payload->>'editorial_item_id' = i.id::text)`,
      [JSON.stringify(LANG)]);
    console.log(`promoted ${r.rowCount} items (inactive)`);
  } else if (mode === "activate") {
    const activity = flag("activity"), locale = flag("locale"), reviewer = flag("reviewer"), limit = Number(flag("limit") ?? 0);
    if (!activity || !locale || !reviewer || !limit) throw Error("--activity, --locale, --limit and --reviewer are required");
    const r = await pool.query(
      `update public.bc_content_items c set is_active = true, reviewed_at = now(), reviewed_by = $3
       where c.id in (select c2.id from public.bc_content_items c2 where c2.activity_key=$1 and c2.language=$2 and not c2.is_active
                      order by c2.level, c2.id limit $4)`,
      [activity, LANG[locale] ?? locale, reviewer, limit]);
    console.log(`activated ${r.rowCount} items for ${activity}/${locale}`);
  }
  const s = await pool.query(
    `select activity_key, language, count(*)::int pointers, count(*) filter (where is_active)::int active, count(*) filter (where reviewed_at is not null)::int reviewed
     from public.bc_content_items where payload ? 'editorial_item_id' group by 1,2 order by 1,2`);
  console.table(s.rows);
} finally { await pool.end(); }
