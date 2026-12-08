/**
 * Read-only export of Cognitive Compass item-bank content for human review.
 *
 *   npm run export:cc-content                  # en
 *   npm run export:cc-content -- de
 *   npm run export:cc-content -- --out /tmp/x en
 *
 * Needs DATABASE_URL (copy .env.example to .env).
 *
 * ANSWER KEYS — WHERE THE OUTPUT MAY AND MAY NOT GO
 *
 * This export carries the scoring key for the whole instrument: every story's
 * idea units, the similarities answer examples and scoring rubric, the
 * semantic-fluency acceptable-response reference, the clock target times and
 * the digit-span trial sequences. It is the most answer-bearing artefact this
 * repository can produce.
 *
 * It used to be written into `docs/audits/`, which is tracked, and this script
 * used to end by telling the operator to commit it. It never was committed —
 * verified, no such blob in any ref — so this is a latent hazard closed, not
 * an incident. But it was one `git add` away, and `npm run
 * check-content-exposure` would NOT have caught it: none of the key names
 * above is in that check's SIGNALS list, and the story text itself sits under
 * `body`, which cannot be a signal word.
 *
 * So the destination is now checked before the database is touched:
 *
 *   * the default output directory is `.review-exports/`, which is gitignored;
 *   * anything git would track is refused, by `scripts/exportGuard.mjs`.
 */
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import pg from "pg";

import { assertSafeDestination } from "./exportGuard.mjs";

const argv = process.argv.slice(2);
const outFlag = argv.indexOf("--out");
const outDir = path.resolve(outFlag === -1 ? ".review-exports" : argv[outFlag + 1]);

// Only skip the argument after `--out` when `--out` is actually present.
// With `outFlag === -1` the expression `outFlag + 1` is 0, which would drop
// the first positional argument — so `-- de` would silently export English.
const positional = argv.filter((a, i) => !a.startsWith("--") && !(outFlag !== -1 && i === outFlag + 1));
const language = (positional[0] ?? "en").toLowerCase();

// The one file this run writes. Named here and handed to the guard, so the
// guard asks git about the actual export rather than about a stand-in.
const outName = `cc-content-export-${language}.json`;

// The destination is checked FIRST — before the credential check and before
// the connection. A bad destination costs nothing to report, cannot leave a
// half-written file behind, and is the failure that matters: refusing it must
// not depend on whether the operator happens to have a .env.
assertSafeDestination(outDir, "the full Cognitive Compass scoring key", [outName]);

// Echoed before connecting so the operator can see which language and which
// destination were actually parsed, rather than discovering it from the
// filename afterwards.
console.log(`export:cc-content — language ${language}, destination ${outDir}`);

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set. Copy .env.example to .env and set it to the");
  console.error("Supabase pooler URL. Refusing to write an empty export, which would");
  console.error("look like a clean result.");
  process.exit(1);
}

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();

try {
  await client.query("begin read only");

  const provenance = await client.query(`
    select task_definition_id, language, source, is_active, rejected,
           (reviewed_at is not null) as has_reviewed_at,
           coalesce(reviewed_by, '(null)') as reviewed_by,
           count(*)::int as rows
    from public.cc_item_bank
    group by 1,2,3,4,5,6,7
    order by 1,2,3,4,5,6,7
  `);

  const items = await client.query(`
    select id::text, task_definition_id, difficulty_tier, source, is_active,
           reviewed_at, reviewed_by, item_family_id, content, created_at
    from public.cc_item_bank
    where language = $1
    order by task_definition_id, difficulty_tier, created_at
  `, [language]);

  const forms = await client.query(`
    select task_definition_id, form_number, content
    from public.cc_rotation_forms
    where language = $1
    order by task_definition_id, form_number
  `, [language]);

  const definitions = await client.query(`
    select id, display_order, content_source, content_static, scoring_config, supports_voice
    from public.cc_task_definitions
    order by display_order
  `);

  const exposure = await client.query(`
    select r.task_definition_id, count(*)::int as responses,
           count(distinct r.item_bank_id)::int as distinct_items
    from public.cc_task_responses r
    group by 1 order by 1
  `);

  await client.query("rollback");

  const stories = items.rows.filter((row) => row.task_definition_id === "story_recall_immediate");
  const similarities = items.rows.filter((row) => row.task_definition_id === "similarities");

  const tally = (values) => Object.entries(values.reduce((acc, value) => {
    acc[value] = (acc[value] ?? 0) + 1;
    return acc;
  }, {})).sort((a, b) => b[1] - a[1]);

  const firstWords = (text, n) => String(text ?? "").trim().split(/\s+/).slice(0, n).join(" ").toLowerCase();
  const leadingName = (text) => (String(text ?? "").match(/^[A-Z][a-z]+/) ?? [""])[0];
  const pairKey = (pair) => [...(pair ?? [])].map((word) => String(word).toLowerCase().trim()).sort().join(" + ");

  const checks = {
    stories: {
      count: stories.length,
      opening_three_words_top: tally(stories.map((row) => firstWords(row.content?.body, 3))).slice(0, 15),
      leading_names_top: tally(stories.map((row) => leadingName(row.content?.body))).slice(0, 20),
      duplicate_titles: tally(stories.map((row) => String(row.content?.title ?? "").toLowerCase())).filter(([, n]) => n > 1),
      word_count_range: [
        Math.min(...stories.map((row) => Number(row.content?.word_count ?? 0))),
        Math.max(...stories.map((row) => Number(row.content?.word_count ?? 0))),
      ],
      idea_unit_counts: tally(stories.map((row) => (row.content?.idea_units ?? []).length)),
      tiers: tally(stories.map((row) => row.difficulty_tier)),
    },
    similarities: {
      count: similarities.length,
      tiers: tally(similarities.map((row) => row.difficulty_tier)),
      duplicate_pairs: tally(similarities.map((row) => pairKey(row.content?.pair))).filter(([, n]) => n > 1),
      repeated_words: tally(similarities.flatMap((row) => (row.content?.pair ?? []).map((word) => String(word).toLowerCase()))).filter(([, n]) => n > 1),
    },
  };

  fs.mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, outName);
  fs.writeFileSync(outFile, JSON.stringify({
    exported_at: new Date().toISOString(),
    language,
    provenance: provenance.rows,
    exposure: exposure.rows,
    checks,
    task_definitions: definitions.rows,
    rotation_forms: forms.rows,
    items: items.rows,
  }, null, 2));

  console.log("Provenance (all languages):");
  console.table(provenance.rows);
  console.log("Automated checks:");
  console.log(JSON.stringify(checks, null, 2));
  console.log(`\nWrote ${outFile} (${items.rows.length} item rows).`);
  console.log("");
  console.log("This file carries the scoring key for the whole instrument. Keep it out of");
  console.log("the repository: send it to the reviewer directly, and do not paste it back");
  console.log("into a chat, an issue or a commit.");
} finally {
  await client.end();
}
