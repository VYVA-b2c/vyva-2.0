#!/usr/bin/env node
/**
 * Export current story-recall items for native-speaker review.
 *
 * WHY THIS EXISTS
 *
 * Before DRK Germany or Diputación de Zamora see this content, the German and
 * Spanish sets want a native reader. Owner approval is not native-speaker
 * review: `reviewed_by = 'karim'` on 1,164 rows records that Karim approved
 * them, not that a native speaker checked the grammar, register or the
 * accepted-answer variants.
 *
 * WHAT IT EXPORTS, AND WHY NOT EVERYTHING
 *
 * Only **current-aligned** rows: an active pointer in `bc_content_items` whose
 * editorial row satisfies the voice reader's own join (`engine_level = level`).
 * That is 100 story-recall items per non-English locale, not the 138 active
 * ones. The other 38 are superseded copies the voice reader refuses, so
 * reviewing them buys nothing — and a reviewer handed 138 items would spend a
 * third of their time on content no member can be served.
 *
 * ANSWER KEYS — WHERE THE OUTPUT MAY AND MAY NOT GO
 *
 * Every exported item carries its accepted-answer variants. That is answer-key
 * material, and this repository is public; a deletion does not undo publishing.
 * So:
 *
 *   * the default output directory is `.review-exports/`, which is gitignored;
 *   * the script REFUSES to write anywhere git does not ignore, and says why.
 *
 * That refusal is the point. `scripts/export-cc-content-audit.mjs` writes its
 * export into `docs/audits/`, which is tracked — so committing its output
 * would put answer keys in a public repository. This script does not repeat
 * that shape.
 *
 * OUTPUT
 *
 *   <out>/story-review-<locale>.csv    one row per question, for a spreadsheet
 *   <out>/story-review-<locale>.html   a reading sheet grouped by question-frame
 *
 * The HTML groups by question-frame rather than listing items flat. Roughly
 * 100 stories sit behind 61 distinct frames per locale, so siblings differ
 * only in the swapped noun — judging the frame once and then scanning its
 * variants is far faster than reading 100 unrelated stories, and it makes an
 * inconsistent variant obvious by sitting next to its siblings.
 *
 * USAGE
 *
 *   npm run export:story-review                 # de and es
 *   npm run export:story-review -- de           # one locale
 *   npm run export:story-review -- de es fr pt
 *   npm run export:story-review -- --out /tmp/x de
 *
 * Needs DATABASE_URL (copy .env.example to .env). Like the drift guard, it
 * exits NON-ZERO without one rather than producing an empty export that looks
 * like a clean result.
 */

import "dotenv/config";

import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";

import { groupByFrame, toCsv, toHtml } from "./voiceStoryReview.mjs";

const argv = process.argv.slice(2);
const outFlag = argv.indexOf("--out");
const outDir = path.resolve(outFlag === -1 ? ".review-exports" : argv[outFlag + 1]);
const locales = argv.filter((a, i) => !a.startsWith("--") && i !== outFlag + 1);
const wanted = locales.length ? locales : ["de", "es"];

const connectionString =
  process.env.DATABASE_URL ||
  process.env.POSTGRES_URL ||
  process.env.POSTGRES_PRISMA_URL ||
  process.env.POSTGRES_URL_NON_POOLING;

if (!connectionString) {
  console.error("✗ export-voice-story-review: no database configured.");
  console.error("  Set DATABASE_URL (copy .env.example to .env). Refusing to write an");
  console.error("  empty export, which would look like a clean result.");
  process.exit(1);
}

/**
 * The output carries answer keys, so it may only land where git ignores it.
 * Asking git itself beats maintaining a list of paths here.
 */
function refuseIfTracked(dir) {
  const probe = path.join(dir, "story-review-probe.csv");
  let ignored = false;
  try {
    execFileSync("git", ["check-ignore", "-q", probe], { stdio: "ignore" });
    ignored = true;
  } catch {
    ignored = false;
  }
  if (!ignored) {
    console.error(`✗ export-voice-story-review: ${dir} is not gitignored.`);
    console.error("");
    console.error("  This export contains accepted-answer variants — answer-key material —");
    console.error("  and this repository is public. Deleting a committed blob does not undo");
    console.error("  publishing it; GitHub keeps it until Support purges it.");
    console.error("");
    console.error("  Write to .review-exports/ (the default), or pass --out with a path");
    console.error("  outside the repository.");
    process.exit(1);
  }
}

const SQL = `
  select v.id            as item_id,
         c.level         as level,
         v.max_points    as max_points,
         v.prompt        as story,
         v.scorer_key    as scorer,
         v.scorer_version as scorer_version,
         coalesce(
           (select jsonb_agg(jsonb_build_object(
                     'detail_id', d->>'id',
                     'question',  d->>'question',
                     'accepted',  coalesce(d->'variants', '[]'::jsonb))
                   order by ord)
              from jsonb_array_elements(v.answer_key->'details') with ordinality as z(d, ord)),
           '[]'::jsonb) as details
    from public.bc_content_items c
    join bc_editorial.voice_practice_items v
      on v.id::text = c.payload->>'editorial_item_id'
   where c.is_active
     and c.activity_key = 'immediate_story_recall'
     and v.engine_level = c.level          -- the voice reader's own join: current only
     and split_part(v.locale, '-', 1) = $1
   order by c.level, v.id
`;

refuseIfTracked(outDir);
mkdirSync(outDir, { recursive: true });

const client = new pg.Client({ connectionString });
await client.connect();
try {
  for (const locale of wanted) {
    const { rows } = await client.query(SQL, [locale]);
    if (rows.length === 0) {
      console.error(`✗ ${locale}: no current-aligned story recall items. Nothing written.`);
      continue;
    }
    const frames = groupByFrame(rows);
    const csvPath = path.join(outDir, `story-review-${locale}.csv`);
    const htmlPath = path.join(outDir, `story-review-${locale}.html`);
    writeFileSync(csvPath, toCsv(rows));
    writeFileSync(htmlPath, toHtml(locale, rows, frames));
    const questions = rows.reduce((n, r) => n + r.details.length, 0);
    console.log(
      `✓ ${locale}: ${rows.length} items, ${frames.length} frames, ${questions} questions`,
    );
    console.log(`    ${csvPath}`);
    console.log(`    ${htmlPath}`);
  }
} finally {
  await client.end().catch(() => {});
}

console.log("");
console.log("These files carry accepted answers. Keep them out of the repository.");
