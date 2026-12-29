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

/**
 * SCOPED ALLOWANCES — one signal, in one file, at one exact count, with a
 * reason, and only while the provenance that makes it harmless still holds.
 *
 * Why this exists rather than a path-wide ALLOWED entry. `answer_key` is a real
 * column in `bc_editorial.voice_practice_items`, so a migration that writes it
 * must name it, and the global signal has to keep matching — the three
 * incidents this check was built for all wrote a column with an answer in it.
 * A path entry in ALLOWED would excuse the file for EVERY signal and for any
 * number of occurrences, which is exactly the hole: a later commit could add a
 * literal accepted-answer payload to the same file and the check would stay
 * green. So the allowance is narrowed on four axes at once:
 *
 *   path    exact, so moving the file revokes it
 *   signal  exact, so a different signal in the same file still fails
 *   count   exact, so a second answer-bearing INSERT still fails
 *   reason  mandatory, and it has to say why the match is not an answer
 *
 * And it is CONDITIONAL. `requires` patterns must all be present and `forbids`
 * patterns must all be absent, so the allowance holds only while the value is
 * still read at execution time from the private source table. Replace the
 * source-derived expression with a literal and the allowance stops applying —
 * the file fails with the reason named, rather than passing on a stale excuse.
 *
 * An allowance that matches nothing is STALE and fails too. An exemption that
 * outlives the thing it excused is how an allowlist rots into a blanket.
 */
export const SCOPED_ALLOWANCES = [
  {
    path: "migrations/0138_bc_release_reviewed_english_spoken_riddles.sql",
    signal: "answer_key",
    count: 1,
    reason:
      "The occurrence is the real `bc_editorial.voice_practice_items.answer_key` " +
      "column in an INSERT…SELECT transformation. The migration contains no literal " +
      "prompts, primary answers or accepted-answer values; those are read at " +
      "execution time from private Development table " +
      "`bc_editorial.riddle_bank_items`.",
    requires: [
      {
        pattern: /from\s+bc_editorial\.riddle_bank_items\b/i,
        description: "the INSERT still sources its rows from bc_editorial.riddle_bank_items",
      },
      {
        pattern:
          /jsonb_build_object\s*\(\s*'primary'\s*,\s*primary_answer\s*,\s*'accept'\s*,\s*to_jsonb\s*\(\s*accepted_answers\s*\)\s*\)/i,
        description:
          "answer_key is still built from the source columns primary_answer and accepted_answers",
      },
    ],
    forbids: [
      {
        pattern: /'primary'\s*,\s*'/i,
        description: "a literal primary answer passed to jsonb_build_object",
      },
      {
        pattern: /'accept'\s*,\s*(?:array\s*\[|'\{|jsonb_build_array\s*\(\s*')/i,
        description: "a literal accepted-answer list passed to jsonb_build_object",
      },
    ],
  },
  {
    path: "migrations/0142_bc_release_translated_spoken_riddles.sql",
    signal: "answer_key",
    count: 1,
    reason:
      "Same shape as 0138, for the de-DE, es-ES, fr-FR and pt-PT banks: the " +
      "occurrence is the real `bc_editorial.voice_practice_items.answer_key` " +
      "column in an INSERT…SELECT. No literal prompt, primary answer or " +
      "accepted-answer value appears; all are read at execution time from the " +
      "private Development table `bc_editorial.riddle_bank_items`. The accept " +
      "list is the source array with the row's own primary folded in, which is " +
      "why `accept_with_primary` and not a literal.",
    requires: [
      {
        pattern: /from\s+bc_editorial\.riddle_bank_items\b/i,
        description: "the INSERT still sources its rows from bc_editorial.riddle_bank_items",
      },
      {
        pattern:
          /jsonb_build_object\s*\(\s*'primary'\s*,\s*primary_answer\s*,\s*'accept'\s*,\s*to_jsonb\s*\(\s*accept_with_primary\s*\)\s*\)/i,
        description:
          "answer_key is still built from the source columns primary_answer and accept_with_primary",
      },
      {
        pattern: /unnest\s*\(\s*r\.accepted_answers\s*\|\|\s*r\.primary_answer\s*\)/i,
        description: "accept_with_primary is still derived from the source accepted_answers column",
      },
    ],
    forbids: [
      {
        pattern: /'primary'\s*,\s*'/i,
        description: "a literal primary answer passed to jsonb_build_object",
      },
      {
        pattern: /'accept'\s*,\s*(?:array\s*\[|'\{|jsonb_build_array\s*\(\s*')/i,
        description: "a literal accepted-answer list passed to jsonb_build_object",
      },
    ],
  },
  {
    path: "migrations/0150_bc_release_ai_reviewed_riddle_levels.sql",
    signal: "answer_key",
    count: 1,
    reason:
      "The migration contains no literal prompt or answer. It copies the existing " +
      "private answer_key column byte-for-byte from each currently active translated " +
      "Spoken Riddles editorial row while replacing only its reviewed difficulty level.",
    requires: [
      {
        pattern: new RegExp("i\\.prompt\\s*,\\s*i\\.scorer_key\\s*,\\s*i\\.scorer_version\\s*,\\s*i\\.max_points\\s*,\\s*i\\.answer_key", "i"),
        description: "the successor row still copies prompt, scorer contract and answer_key from the private source row",
      },
      {
        pattern: new RegExp("join\\s+public\\.bc_content_items\\s+c[\\s\\S]*?c\\.payload->>'editorial_item_id'=i\\.id::text\\s+and\\s+c\\.is_active", "i"),
        description: "the copied row is still selected through its currently active runtime pointer",
      },
      {
        pattern: new RegExp("n\\.content_hash<>o\\.content_hash", "i"),
        description: "post-release verification still requires the successor content to be byte-identical to its retired source",
      },
    ],
    forbids: [
      {
        pattern: /'primary'\s*,\s*'/i,
        description: "a literal primary answer passed to jsonb_build_object",
      },
      {
        pattern: /'accept'\s*,\s*(?:array\s*\[|'\{|jsonb_build_array\s*\(\s*')/i,
        description: "a literal accepted-answer list",
      },
    ],
  },
  {
    path: "migrations/0158_bc_refine_target_count_formal_register.sql",
    signal: "answer_key",
    count: 1,
    reason:
      "The migration contains no literal prompt answer or accepted-answer list. " +
      "It copies the private answer_key column from each currently active Target " +
      "Counting source row while replacing only the locale-specific instruction prefix.",
    requires: [
      {
        pattern: /join\s+bc_editorial\.voice_practice_items\s+i[\s\S]*?i\.id::text=c\.payload->>'editorial_item_id'[\s\S]*?where\s+c\.is_active\s+and\s+c\.activity_key='target_count'/i,
        description: "the copied row is still selected through an active Target Counting runtime pointer",
      },
      {
        pattern: /scorer_key\s*,\s*scorer_version\s*,\s*max_points\s*,\s*answer_key\s*,\s*review_status/i,
        description: "the successor still copies its private scorer and answer columns from the source row",
      },
      {
        pattern: /de_digest<>'c49453fcd1a948ad4f7c734fb134202e'/i,
        description: "the preflight still pins the derived successor content digests",
      },
    ],
    forbids: [
      {
        pattern: /'primary'\s*,\s*'/i,
        description: "a literal primary answer",
      },
      {
        pattern: /'accept'\s*,\s*(?:array\s*\[|'\{|jsonb_build_array\s*\(\s*')/i,
        description: "a literal accepted-answer list",
      },
    ],
  },
  {
    path: "migrations/0159_bc_refine_spoken_riddles_formal_register.sql",
    signal: "answer_key",
    count: 1,
    reason:
      "The migration contains no literal riddle answer or accepted-answer list. " +
      "It copies the private answer_key column byte-for-byte from each exact active " +
      "Spoken Riddles predecessor while replacing only its reviewed prompt register.",
    requires: [
      {
        pattern: /join\s+bc_editorial\.voice_practice_items\s+i[\s\S]*?i\.id::text=c\.payload->>'editorial_item_id'[\s\S]*?c\.activity_key='spoken_riddles'/i,
        description: "the successor source is still reached through an active Spoken Riddles pointer",
      },
      {
        pattern: /i\.scorer_key\s*,\s*i\.scorer_version\s*,\s*i\.max_points\s*,\s*i\.answer_key\s*,\s*i\.review_status/i,
        description: "the successor still copies its private scorer and answer columns from the source row",
      },
      {
        pattern: /n\.answer_key\s+is\s+distinct\s+from\s+o\.answer_key/i,
        description: "post-release verification still requires byte-identical answer keys",
      },
    ],
    forbids: [
      {
        pattern: /'primary'\s*,\s*'/i,
        description: "a literal primary answer",
      },
      {
        pattern: /'accept'\s*,\s*(?:array\s*\[|'\{|jsonb_build_array\s*\(\s*')/i,
        description: "a literal accepted-answer list",
      },
    ],
  },
  {
    path: "migrations/0160_bc_refine_spoken_riddles_es_formal_register.sql",
    signal: "answer_key",
    count: 1,
    reason:
      "The migration contains no literal riddle answer or accepted-answer list. " +
      "It copies the private answer_key column byte-for-byte from seven exact active " +
      "Spanish Spoken Riddles predecessors while replacing only prompt register.",
    requires: [
      {
        pattern: /join\s+bc_editorial\.voice_practice_items\s+i[\s\S]*?i\.id::text=c\.payload->>'editorial_item_id'[\s\S]*?c\.activity_key='spoken_riddles'/i,
        description: "the successor source is still reached through an active Spoken Riddles pointer",
      },
      {
        pattern: /i\.scorer_key\s*,\s*i\.scorer_version\s*,\s*i\.max_points\s*,\s*i\.answer_key\s*,\s*i\.review_status/i,
        description: "the successor still copies its private scorer and answer columns from the source row",
      },
      {
        pattern: /n\.answer_key\s+is\s+distinct\s+from\s+o\.answer_key/i,
        description: "post-release verification still requires byte-identical answer keys",
      },
    ],
    forbids: [
      {
        pattern: /'primary'\s*,\s*'/i,
        description: "a literal primary answer",
      },
      {
        pattern: /'accept'\s*,\s*(?:array\s*\[|'\{|jsonb_build_array\s*\(\s*')/i,
        description: "a literal accepted-answer list",
      },
    ],
  },
  {
    path: "migrations/0142_bc_release_curious_minds_participation.sql",
    signal: "answer_key",
    count: 1,
    reason:
      "The INSERT writes the real answer_key column, but its value is only the " +
      "constant participation marker. Rows come exclusively from answerless " +
      "open-ended prompts in the private Curious Minds source table; factual " +
      "hooks and their answers are excluded.",
    requires: [
      {
        pattern: /from\s+bc_editorial\.curious_minds_items\b/i,
        description: "the INSERT still sources from the private Curious Minds table",
      },
      {
        pattern: /c\.kind\s*=\s*'prompt'/i,
        description: "the source is still restricted to open-ended prompt rows",
      },
      {
        pattern: /c\.answer\s+is\s+null/i,
        description: "the source still excludes every row carrying an answer",
      },
      {
        pattern: /jsonb_build_object\s*\(\s*'participation'\s*,\s*true\s*\)/i,
        description: "the written key is still the constant participation marker",
      },
    ],
    forbids: [
      {
        pattern: /jsonb_build_object\s*\(\s*'participation'\s*,\s*true\s*,/i,
        description: "additional fields added to the participation marker",
      },
      {
        pattern: /jsonb_build_object\s*\(\s*'participation'\s*,\s*(?!true\b)/i,
        description: "a participation value other than the literal true marker",
      },
    ],
  },
];

/**
 * A reason that does not say why the match is harmless is not a reason. Short
 * strings like "ok" or "known" are how the first allowlist in this repository
 * would have died, so the shape is enforced rather than trusted.
 */
export function validateAllowances(allowances = SCOPED_ALLOWANCES) {
  const problems = [];
  const seen = new Set();
  for (const [index, a] of allowances.entries()) {
    const where = `SCOPED_ALLOWANCES[${index}]`;
    if (!a.path || typeof a.path !== "string") problems.push(`${where}: path is required`);
    if (!a.signal || typeof a.signal !== "string") problems.push(`${where}: signal is required`);
    if (!Number.isInteger(a.count) || a.count < 1) {
      problems.push(`${where}: count must be a positive integer — an allowance for zero occurrences is a stale allowance`);
    }
    if (typeof a.reason !== "string" || a.reason.trim().length < 40) {
      problems.push(`${where}: reason is required and must say why the match is not an answer key`);
    }
    if (a.signal && !SIGNAL_SET.has(String(a.signal).toLowerCase())) {
      problems.push(`${where}: signal "${a.signal}" is not in SIGNALS, so it can never match`);
    }
    const key = `${a.path}\u0000${String(a.signal).toLowerCase()}`;
    if (seen.has(key)) problems.push(`${where}: duplicate allowance for ${a.path} / ${a.signal}`);
    seen.add(key);
  }
  return problems;
}

/**
 * Decide which of a file's matched signals are excused, and why the rest are
 * not. Pure, so the mutation tests can drive it with fixtures.
 *
 * @returns {{excused: Set<string>, problems: Array<{signal: string, detail: string}>, matched: Set<number>}}
 */
export function evaluateScopedAllowances(path, text, found, allowances = SCOPED_ALLOWANCES) {
  const excused = new Set();
  const problems = [];
  const matched = new Set();

  for (const [index, a] of allowances.entries()) {
    if (a.path !== path) continue;
    const signal = String(a.signal).toLowerCase();
    const at = found.get(signal);
    if (!at) continue; // not matched here: stale unless some other file matches it

    matched.add(index);

    if (at.count !== a.count) {
      problems.push({
        signal,
        detail: `appears ${at.count} ${at.count === 1 ? "time" : "times"}, but the scoped allowance covers exactly ${a.count}. A new occurrence is a new place an answer could be written — re-read the file and update the count deliberately, or remove the occurrence`,
      });
      continue;
    }

    const missing = (a.requires ?? []).filter((r) => !r.pattern.test(text));
    const present = (a.forbids ?? []).filter((f) => f.pattern.test(text));

    if (missing.length > 0 || present.length > 0) {
      const detail = [
        ...missing.map((r) => `no longer true: ${r.description}`),
        ...present.map((f) => `now present: ${f.description}`),
      ].join("; ");
      problems.push({
        signal,
        detail: `the scoped allowance no longer applies — ${detail}. The allowance holds only while the value is derived from the private source table`,
      });
      continue;
    }

    excused.add(signal);
  }

  return { excused, problems, matched };
}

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

export function main() {
  const failures = [];
  const unusedAllowances = new Set(ALLOWED.keys());
  const unusedScoped = new Set(SCOPED_ALLOWANCES.keys());

  const malformed = validateAllowances();
  if (malformed.length > 0) {
    console.error("\ncheck-content-exposure FAILED — the allowance list itself is malformed.\n");
    for (const problem of malformed) console.error(`  ${problem}`);
    console.error("");
    return 1;
  }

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

    // Scoped allowances excuse ONE signal each. Every other signal this file
    // matched still has to answer for itself, which is the whole point of
    // scoping: the file stays under the scanner, only the named occurrence is
    // accounted for.
    const scoped = evaluateScopedAllowances(path, text, found);
    for (const index of scoped.matched) unusedScoped.delete(index);

    const remaining = new Map([...found].filter(([signal]) => !scoped.excused.has(signal)));

    if (remaining.size === 0 && scoped.problems.length === 0) continue;

    failures.push({
      path,
      found: remaining,
      allowanceProblems: scoped.problems,
    });
  }

  const stale = [...unusedAllowances];
  const staleScoped = [...unusedScoped].map((index) => SCOPED_ALLOWANCES[index]);

  if (failures.length === 0 && stale.length === 0 && staleScoped.length === 0) {
    console.log(
      `check-content-exposure: clean. No answer-bearing content in the tracked tree ` +
        `(${ALLOWED.size} allowed paths and ${SCOPED_ALLOWANCES.length} scoped allowances, all still matching).`,
    );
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
      for (const problem of failure.allowanceProblems ?? []) {
        console.error(`      ${problem.signal} — ${problem.detail}`);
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

  if (staleScoped.length > 0) {
    console.error(
      "check-content-exposure: these scoped allowances matched nothing. An exemption that\n" +
        "outlives what it excused is how an allowlist becomes a blanket — remove it from\n" +
        "SCOPED_ALLOWANCES, or correct its path, signal and count to what the file now holds:\n",
    );
    for (const a of staleScoped) {
      console.error(`  ${a.path}`);
      console.error(`      expected ${a.signal} x${a.count}, found none`);
    }
    console.error("");
  }

  return 1;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.exit(main());
}
