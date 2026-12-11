/**
 * Stage the existing website Memory Match, Word Recall and Sequence Memory
 * registries in the shared Brain Coach content table.
 *
 * Dry-run by default; `--apply` requires DATABASE_URL. Rows are inserted
 * inactive and unreviewed. This script never activates activities, content,
 * programmes or enrollments.
 */
import { pathToFileURL } from "node:url";
import pg from "pg";
import { memoryGameRegistry } from "../src/games/memory/memoryGameRegistry";
import type { MemoryGameType, MemoryGameVariantContent } from "../src/games/memory/types";

export const TOUCH_MEMORY_CONTENT_VERSION = "2026-12-11.website-memory-v1";
export const TOUCH_MEMORY_ACTIVITIES = ["memory_match", "word_recall", "sequence_memory"] as const;
const LANGUAGES = ["en", "es", "fr", "de", "it", "pt"] as const;

export type TouchMemoryRow = {
  activity_key: typeof TOUCH_MEMORY_ACTIVITIES[number];
  level: number;
  language: typeof LANGUAGES[number];
  payload: Record<string, unknown>;
  content_version: string;
};

function engineLevel(activity: TouchMemoryRow["activity_key"], legacyLevel: number): number {
  return Math.min(5, Math.max(1, Math.ceil(legacyLevel / (activity === "memory_match" ? 8 : 4))));
}

function canonicalPayload(
  activity: TouchMemoryRow["activity_key"],
  variantId: string,
  legacyLevel: number,
  content: MemoryGameVariantContent,
): Record<string, unknown> {
  const source = content.payload;
  const common = {
    title: content.title,
    prompt: content.prompt,
    source_variant_id: variantId,
    source_legacy_level: legacyLevel,
  };
  if (activity === "memory_match") {
    return {
      ...common,
      pair_items: source.pairItems,
      theme_id: source.themeId,
      band_id: source.bandId,
      level_band: source.levelBand,
      preview_seconds: source.previewSeconds,
      show_labels: source.showLabels,
      mismatch_reveal_ms: source.mismatchRevealMs,
      match_reveal_ms: source.matchRevealMs,
    };
  }
  if (activity === "word_recall") {
    return {
      ...common,
      words: source.words,
      distractors: source.distractors,
      distraction_type: source.distractionType,
      level_band: source.levelBand,
      recall_mode: source.recallMode,
      theme_id: source.themeId,
      theme_emoji: source.themeEmoji,
      word_icons: source.wordIcons,
      show_word_cues: source.showWordCues,
      challenge_kind: source.challengeKind,
    };
  }
  return {
    ...common,
    tiles: source.tiles,
    sequence: source.sequence,
    reverse: source.reverse,
    level_band: source.levelBand,
    tempo_ms: source.tempoMs,
  };
}

export function buildTouchMemoryRows(): TouchMemoryRow[] {
  return TOUCH_MEMORY_ACTIVITIES.flatMap((activity) => {
    const definition = memoryGameRegistry[activity as MemoryGameType];
    return definition.levels.flatMap((level) => level.variants.flatMap((variant) =>
      LANGUAGES.map((language) => {
        const content = variant.content[language];
        if (!content) throw new Error(`${activity}/${variant.id} has no ${language} content`);
        return {
          activity_key: activity,
          level: engineLevel(activity, level.level),
          language,
          payload: canonicalPayload(activity, variant.id, level.level, content),
          content_version: TOUCH_MEMORY_CONTENT_VERSION,
        };
      }),
    ));
  });
}

export function summarizeTouchMemoryRows(rows: readonly TouchMemoryRow[]) {
  return TOUCH_MEMORY_ACTIVITIES.map((activity) => {
    const selected = rows.filter((row) => row.activity_key === activity);
    return {
      activity,
      rows: selected.length,
      languages: new Set(selected.map((row) => row.language)).size,
      engineLevels: [...new Set(selected.map((row) => row.level))].sort(),
    };
  });
}

async function apply(rows: TouchMemoryRow[]) {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required with --apply");
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("select pg_advisory_xact_lock(hashtext('bc-stage-touch-memory-content-v1'))");
    const activities = await client.query<{ key: string; is_active: boolean }>(
      `select key, is_active from public.bc_activities where key = any($1::text[]) order by key for update`,
      [[...TOUCH_MEMORY_ACTIVITIES]],
    );
    if (activities.rowCount !== 3 || activities.rows.some((row) => row.is_active)) {
      throw new Error("all three activities must be registered and inactive before content staging");
    }
    const levels = await client.query<{ count: string }>(
      `select count(*) from public.bc_activity_levels where activity_key = any($1::text[])`,
      [[...TOUCH_MEMORY_ACTIVITIES]],
    );
    if (Number(levels.rows[0]?.count) !== 15) throw new Error("expected exactly 15 activity-level rows");
    const existing = await client.query<{ count: string }>(
      `select count(*) from public.bc_content_items where activity_key = any($1::text[])`,
      [[...TOUCH_MEMORY_ACTIVITIES]],
    );
    if (Number(existing.rows[0]?.count) !== 0) throw new Error("target content already exists; refusing to mix or overwrite banks");

    for (let offset = 0; offset < rows.length; offset += 250) {
      const batch = rows.slice(offset, offset + 250);
      await client.query(
        `insert into public.bc_content_items
           (activity_key, level, language, payload, is_active, content_version, reviewed_at, reviewed_by)
         select x.activity_key, x.level, x.language, x.payload, false, x.content_version, null, null
           from jsonb_to_recordset($1::jsonb) as x(
             activity_key text, level integer, language text, payload jsonb, content_version text
           )`,
        [JSON.stringify(batch)],
      );
    }
    const verified = await client.query<{ count: string }>(
      `select count(*) from public.bc_content_items
        where activity_key = any($1::text[]) and content_version = $2 and not is_active
          and reviewed_at is null and reviewed_by is null`,
      [[...TOUCH_MEMORY_ACTIVITIES], TOUCH_MEMORY_CONTENT_VERSION],
    );
    if (Number(verified.rows[0]?.count) !== rows.length) throw new Error("post-insert row count or inactive/review state mismatch");
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

async function main() {
  const rows = buildTouchMemoryRows();
  if (rows.length !== 5_280) throw new Error(`expected 5280 staged rows, built ${rows.length}`);
  console.table(summarizeTouchMemoryRows(rows));
  if (process.argv.includes("--apply")) {
    await apply(rows);
    console.log(`staged ${rows.length} inactive, unreviewed rows`);
  } else {
    console.log("dry run only; pass --apply with DATABASE_URL to stage rows");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void main();
}
