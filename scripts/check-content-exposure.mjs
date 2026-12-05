#!/usr/bin/env node
/**
 * Fails when answer-bearing content is in the repository.
 *
 * This repository is public. Answer keys have reached it three separate times:
 * the Spatial Navigator route solutions (PR #1256, October, removed by #1328
 * two months later), the Spanish riddle bank with its accepted-answer variants
 * (PR #1326, closed unmerged but still retained as `refs/pull/1326/head`), and
 * the Curious Minds Spanish drafts carrying a `fact_answer` on every hook
 * (removed by #1329). Each time the rule was already written down, in
 * CLAUDE.md and in content/brain-coach/README.md, and writing it down did not
 * stop it.
 *
 * Deleting the file afterwards does not undo it: GitHub keeps the blob and the
 * pull-request ref, so the only remedy is a Support purge. That asymmetry is
 * why this runs before the merge rather than after.
 *
 * It scans the whole tracked tree, not just the diff. A diff-only check would
 * have missed the Spatial Navigator seed, which sat in `schema/` for two
 * months after the commit that added it.
 *
 * WHAT IT DOES NOT COVER. It looks for content, which means data: a record
 * with an answer in it. A column named `fact_answer` in a CREATE TABLE, a
 * TypeScript field, or an LLM prompt that names the field it wants back are
 * all definitions, not answers, and flagging them would make the check fire on
 * every migration — which is how a check becomes noise people switch off. The
 * cost of drawing the line there: a bank embedded in a .ts or .mjs source file
 * would not be caught. All three real incidents were data files, so that is
 * the proven path; if a generator starts carrying its bank inline, this needs
 * widening.
 *
 * Run: npm run check:content-exposure
 */

import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";

/**
 * Keys and column names that carry an answer, a solution or a scoring key.
 *
 * Deliberately NOT here: a bare `accepted` or `correct`. Those are ordinary
 * status words — "Accepted" and "Connected" appear as UI strings in every
 * locale file, as an enum value in a Drizzle snapshot, and as a field in the
 * ElevenLabs agent config. Including them produced seven false positives and
 * would have needed seven allowlist entries. The compound forms are specific
 * enough to mean what they say.
 */
export const SIGNALS = [
  "answer", "answers", "answer_key", "answerKey", "answer_keys",
  "fact_answer", "factAnswer",
  "accepted_answers", "acceptedAnswers", "accepted_variants", "acceptedVariants",
  "expected_response", "expectedResponse", "expected_target_response",
  "solution", "solutions", "solution_path", "solutionPath",
  "route_nodes", "routeNodes",
  "is_correct", "isCorrect", "correct_option_id", "correctOptionId",
  "scoring_key", "scoringKey",
];

const DATA = /\.(json|jsonl|ndjson|csv|tsv|ya?ml)$/i;
const SQL = /\.sql$/i;
const YAML = /\.ya?ml$/i;
const SEPARATED = /\.(csv|tsv)$/i;
const PROSE = /\.(md|mdx|txt)$/i;

/**
 * One matcher per format, because a format this scans but cannot read is worse
 * than one it does not scan at all: `isScanned` said yes for YAML, CSV and TSV
 * while every one of them passed a bank straight through a green check.
 *
 * JSON quotes its keys. YAML does not. CSV and TSV put their keys in a header
 * row with no colon anywhere. A single pattern cannot see all three.
 */
const KEYED = new RegExp(`(?:"|')(${SIGNALS.join("|")})(?:"|')\\s*:`, "gi");
const YAML_KEY = new RegExp(`^[ \\t-]*(?:"|')?(${SIGNALS.join("|")})(?:"|')?[ \\t]*:`, "gim");
const BARE = new RegExp(`(?<![\\w.])(${SIGNALS.join("|")})(?![\\w])`, "gi");
const SIGNAL_SET = new Set(SIGNALS.map((signal) => signal.toLowerCase()));

/**
 * Where in a .sql file a signal counts: the COLUMN LIST of a statement that
 * writes data, and nothing else.
 *
 * Not the `create table` that defines such a column — that is the schema
 * answer-bearing content would later go into, not the content, and seven of
 * this repository's migrations define one without holding an answer.
 *
 * Not the values either. `migrations/0058_agewell_action_library_seed.sql`
 * inserts the sentence "A formal assessment can identify risks and solutions",
 * which is member-facing copy, not a solution. Scanning values means matching
 * English prose, and the column list is the precise question anyway: if an
 * INSERT writes a column called `route_nodes` or `answer`, it is writing
 * answers whatever the values look like.
 *
 * Limit: an `insert into t values (…)` with no column list cannot be read this
 * way and is skipped. Every seed in this repository names its columns, and the
 * one that leaked did too.
 */
function sqlColumnListRanges(text) {
  const ranges = [];
  const withColumns = /\b(?:insert\s+into|copy)\s+[\w".]+\s*\(([^)]*)\)/gi;
  for (const match of text.matchAll(withColumns)) {
    const from = match.index + match[0].indexOf("(") + 1;
    ranges.push([from, from + match[1].length]);
  }
  return ranges;
}

/**
 * Files that match a signal and are allowed to. Every entry needs a reason,
 * and the reason has to say why the match is not an answer key — not merely
 * that it has always been there.
 */
export const ALLOWED = new Map([
  // Deliberately empty. Narrowing the signals and scanning data rather than
  // source turned out to need no exceptions at all on `main`: the inventory
  // and the purge request name these fields in prose, which carries no key, so
  // they do not match. An empty list is the honest state and the one to keep —
  // every entry added here is a file whose contents nobody will look at again.
  //
  // To add one: the key is the repo-relative path, the value is a reason that
  // says why the match is NOT an answer key. A reason that only says the file
  // has always been here is not a reason. The check fails if an entry stops
  // matching, so the list cannot quietly rot.
]);

/** Paths under these prefixes are schema metadata, not content. */
const SCHEMA_META = [/^migrations\/meta\//];

const MAX_BYTES = 8 * 1024 * 1024;

/**
 * The matcher, separated from the file walk so the tests can drive it with
 * fixtures instead of needing answer-bearing files on disk.
 *
 * @returns Map of signal -> { count, firstLine }
 */
export function findSignals(path, text) {
  const found = new Map();
  if (SCHEMA_META.some((prefix) => prefix.test(path))) return found;

  const add = (key, line) => {
    const at = found.get(key.toLowerCase());
    if (at) at.count += 1;
    else found.set(key.toLowerCase(), { count: 1, firstLine: line });
  };

  // CSV and TSV carry their keys in the header row and nowhere else, with no
  // colon to anchor on. Matching the body as well would match the answers
  // themselves as if they were field names.
  if (SEPARATED.test(path)) {
    const header = text.split("\n", 1)[0] ?? "";
    const separator = /\.tsv$/i.test(path) ? "\t" : ",";
    for (const field of header.split(separator)) {
      const name = field.trim().replace(/^["']|["']$/g, "").toLowerCase();
      if (SIGNAL_SET.has(name)) add(name, 1);
    }
    return found;
  }

  const isSql = SQL.test(path);
  const ranges = isSql ? sqlColumnListRanges(text) : null;
  const inData = (index) => !ranges || ranges.some(([from, to]) => index >= from && index < to);

  const patterns = isSql ? [BARE] : YAML.test(path) ? [YAML_KEY] : [KEYED];

  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      if (isSql && !inData(match.index)) continue;
      add(match[1], text.slice(0, match.index).split("\n").length);
    }
  }

  // In a document, YAML keys count only inside a fenced yaml block. Run
  // YAML_KEY over the whole file and it matches a TypeScript interface field —
  // `answers: Record<string, string>` in a fenced ts block is indistinguishable
  // from a YAML key — and `design-reference/` is full of those.
  if (PROSE.test(path)) {
    for (const fence of text.matchAll(/^[ \t]*```[ \t]*ya?ml[ \t]*$([\s\S]*?)^[ \t]*```/gim)) {
      const offset = fence.index + fence[0].indexOf(fence[1]);
      for (const match of fence[1].matchAll(YAML_KEY)) {
        add(match[1], text.slice(0, offset + match.index).split("\n").length);
      }
    }
  }
  return found;
}

export function isScanned(path) {
  return DATA.test(path) || SQL.test(path) || PROSE.test(path);
}

function tracked() {
  return execFileSync("git", ["ls-files", "-z"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
    .split("\0")
    .filter(Boolean);
}

function main() {
  const failures = [];
  const unusedAllowances = new Set(ALLOWED.keys());

  for (const path of tracked()) {
    if (!isScanned(path)) continue;

    let size;
    try {
      size = statSync(path).size;
    } catch {
      continue; // not in the working tree
    }
    if (size > MAX_BYTES) {
      failures.push({ path, reason: `is ${size} bytes, over the ${MAX_BYTES}-byte scan limit — a data file this large in a public repository needs a reason`, found: new Map() });
      continue;
    }

    let text;
    try {
      text = readFileSync(path, "utf8");
    } catch {
      continue; // binary
    }

    const found = findSignals(path, text);
    if (found.size === 0) continue;

    if (ALLOWED.has(path)) {
      unusedAllowances.delete(path);
      continue;
    }
    failures.push({ path, found });
  }

  const stale = [...unusedAllowances];

  if (failures.length === 0 && stale.length === 0) {
    console.log(`check-content-exposure: clean. No answer-bearing content in the tracked tree (${ALLOWED.size} allowed paths, all still matching).`);
    return 0;
  }

  if (failures.length > 0) {
    console.error("\ncheck-content-exposure FAILED — this repository is public.\n");
    for (const failure of failures) {
      console.error(`  ${failure.path}`);
      if (failure.reason) {
        console.error(`      ${failure.reason}`);
        continue;
      }
      for (const [key, at] of [...failure.found].sort((a, b) => b[1].count - a[1].count)) {
        console.error(`      ${key} — ${at.count} ${at.count === 1 ? "occurrence" : "occurrences"}, first at line ${at.firstLine}`);
      }
    }
    console.error(`
What to do, in order of preference:

  1. Move the content to verified private storage, or to the bc_editorial
     schema in Development, and reference it from
     content/brain-coach/README.md by name only.
  2. If the match is not an answer — a field name, a status word, a column
     definition — rename it, or add the path to ALLOWED in
     scripts/check-content-exposure.mjs with a reason that says why.

Deleting the file in a later commit does NOT undo publishing it: GitHub keeps
the blob and the pull-request ref, and only a Support purge removes them. See
docs/security/github-history-purge-request.md.
`);
  }

  if (stale.length > 0) {
    console.error("check-content-exposure: these allowances no longer match anything. Remove them from ALLOWED so the list stays honest:\n");
    for (const path of stale) console.error(`  ${path}`);
    console.error("");
  }

  return 1;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.exit(main());
}
