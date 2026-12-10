import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
// @ts-expect-error - plain .mjs script, no declaration file
import {
  ALLOWED,
  SCOPED_ALLOWANCES,
  evaluateScopedAllowances,
  findSignals,
  isScanned,
  validateAllowances,
} from "./check-content-exposure.mjs";

type Found = Map<string, { count: number; firstLine: number }>;
const scan = (path: string, text: string): Found => findSignals(path, text) as Found;
const keys = (found: Found) => [...found.keys()].sort();

/**
 * Fixtures below are SHAPED like the content that reached the public tree but
 * carry no real answers: invented words, invented coordinates. The check has
 * to fire on the shape, and these must never become a reason to commit the
 * real thing in order to test it.
 */

/**
 * The index an allowance occupies in SCOPED_ALLOWANCES is an implementation
 * detail, and a literal index is brittle in exactly one way that has already
 * bitten: adding an allowance ahead of another one renumbers it and fails a
 * test that has nothing to do with the change. Derive it from the path.
 */
const allowanceIndex = (path: string): number => {
  const index = (SCOPED_ALLOWANCES as { path: string }[]).findIndex((a) => a.path === path);
  if (index < 0) throw new Error(`no scoped allowance for ${path}`);
  return index;
};

describe("fires on data, which is what reached the public tree", () => {
  it("catches a seed INSERT carrying route solutions", () => {
    // The shape of schema/spatial_navigator_seed.sql, public from October to December.
    const sql = `
      insert into spatial_nav_maps (grid_cols, grid_rows, route_nodes, step_count)
      values (4, 4, '[{"x":0,"y":0},{"x":1,"y":0}]'::jsonb, 2);
    `;
    expect(keys(scan("schema/some_seed.sql", sql))).toContain("route_nodes");
  });

  it("catches a JSON bank with an answer on every record", () => {
    // The shape of scripts/curious-minds-es-draft-current.json, removed by #1329.
    const json = JSON.stringify({
      hooks: [
        { fact_prompt: "invented question one", fact_answer: "invented answer one" },
        { fact_prompt: "invented question two", fact_answer: "invented answer two" },
      ],
    });
    const found = scan("scripts/some-draft.json", json);
    expect(keys(found)).toContain("fact_answer");
    expect(found.get("fact_answer")?.count).toBe(2);
  });

  it("catches a riddle bank with accepted-answer variants", () => {
    // The shape of the file in PR #1326, still live at refs/pull/1326/head.
    const json = JSON.stringify([
      { question: "invented riddle", answer: "invented", accepted_answers: ["invented", "an invented thing"] },
    ]);
    expect(keys(scan("content/some/riddles.json", json))).toEqual(["accepted_answers", "answer"]);
  });

  it("catches a COPY block", () => {
    const sql = "copy riddle_bank (prompt, answer) from stdin;\ninvented\tinvented\n\\.\n";
    expect(keys(scan("migrations/9999_x.sql", sql))).toContain("answer");
  });

  it("reports where to look", () => {
    const json = `{\n  "a": 1,\n  "b": 2,\n  "answer_key": { "sequence": [1, 2] }\n}`;
    expect(scan("x.json", json).get("answer_key")?.firstLine).toBe(4);
  });
});

describe("stays quiet on definitions, so it does not fire on every migration", () => {
  it("ignores a column named for an answer", () => {
    // migrations/0041_curious_minds.sql and six others define exactly this.
    const sql = `
      create table if not exists public.curious_minds_hooks (
        id uuid primary key default gen_random_uuid(),
        fact_prompt text not null,
        fact_answer text not null,
        language text not null default 'es'
      );
    `;
    expect(scan("migrations/0041_curious_minds.sql", sql).size).toBe(0);
  });

  it("ignores a jsonb column that will hold solutions", () => {
    // schema/spatial_navigator.sql: the table, with no INSERT in it.
    const sql = "create table spatial_nav_maps (\n  route_nodes jsonb not null,\n  step_count integer\n);";
    expect(scan("schema/spatial_navigator.sql", sql).size).toBe(0);
  });

  it("ignores an ALTER that adds such a column", () => {
    const sql = "alter table cc_sessions add column if not exists answer_key jsonb;";
    expect(scan("migrations/9999_x.sql", sql).size).toBe(0);
  });

  it("ignores status words that are not answers", () => {
    // Every locale file has these; a bare `accepted` would cost seven
    // allowlist entries and teach people to ignore the check.
    const json = JSON.stringify({ status: { accepted: "Accepted", correct: "Connected" } });
    expect(scan("src/i18n/locales/en.json", json).size).toBe(0);
  });

  it("ignores schema metadata", () => {
    const json = JSON.stringify({ columns: { answer: { type: "text" } } });
    expect(scan("migrations/meta/0006_snapshot.json", json).size).toBe(0);
  });

  it("does not scan source files, which is a documented limit", () => {
    expect(isScanned("scripts/generate-curious-minds-content.js")).toBe(false);
    expect(isScanned("src/lib/healthVoiceScreenSync.ts")).toBe(false);
    expect(isScanned("scripts/some-draft.json")).toBe(true);
    expect(isScanned("migrations/0041_curious_minds.sql")).toBe(true);
  });
});

describe("the allowlist", () => {
  it("gives a reason for every entry", () => {
    for (const [path, reason] of ALLOWED as Map<string, string>) {
      expect(reason, path).toBeTruthy();
      expect(reason.length, path).toBeGreaterThan(20);
    }
  });

  it("is empty, because prose that names these fields does not match", () => {
    // The inventory and the purge request both discuss answer fields at
    // length. Prose carries no key, so they never match and need no
    // allowance. If this starts failing, something was added — check it has a
    // real reason rather than widening the list by habit.
    expect([...(ALLOWED as Map<string, string>).keys()]).toEqual([]);

    const prose = "Each item holds the question, its answer with accepted variants: the scoring key.";
    expect(scan("content/brain-coach/README.md", prose).size).toBe(0);
  });

  it("still catches a bank pasted into a document", () => {
    // Which is why markdown is scanned at all.
    const doc = 'Example:\n\n```json\n[{"prompt": "x", "answer": "invented"}]\n```\n';
    expect(keys(scan("docs/some-note.md", doc))).toContain("answer");
  });
});

describe("every scanned format is actually readable", () => {
  // Codex found that isScanned() claimed YAML, CSV and TSV while the matcher
  // only understood quoted-and-colonned JSON keys, so a bank in any of those
  // passed a green check. A format this scans but cannot read is worse than
  // one it does not scan: someone trusts the green.
  it("catches a YAML bank with unquoted keys", () => {
    const yaml = "hooks:\n  - fact_prompt: invented question\n    fact_answer: invented answer\n";
    expect(keys(scan("scripts/bank.yaml", yaml))).toContain("fact_answer");
  });

  it("catches a .yml bank too", () => {
    expect(keys(scan("content/bank.yml", "answer: invented\n"))).toContain("answer");
  });

  it("catches a CSV header naming an answer column", () => {
    const csv = "prompt,answer,hint\ninvented question,invented answer,invented hint\n";
    expect(keys(scan("content/bank.csv", csv))).toEqual(["answer"]);
  });

  it("catches a TSV header", () => {
    expect(keys(scan("content/bank.tsv", "prompt\tanswer\ninvented\tinvented\n"))).toContain("answer");
  });

  it("handles a quoted CSV header field", () => {
    expect(keys(scan("content/bank.csv", '"prompt","answer"\n"q","a"\n'))).toContain("answer");
  });

  it("reads only the CSV header, not the body", () => {
    // Matching the body would match the answers themselves as field names, and
    // a column called `prompt` whose values mention an answer is not a key.
    const csv = "prompt,hint\nwhat is the answer: nobody knows,think\n";
    expect(scan("content/notes.csv", csv).size).toBe(0);
  });

  it("does not flag an ordinary workflow file", () => {
    const yml = "name: CI\njobs:\n  quality:\n    steps:\n      - run: npm test\n";
    expect(scan(".github/workflows/ci.yml", yml).size).toBe(0);
  });
});

describe("documents", () => {
  it("catches a bank in a fenced yaml block", () => {
    expect(keys(scan("docs/note.md", "Example:\n\n```yaml\nanswer: invented\n```\n"))).toContain("answer");
  });

  it("catches a bank in a fenced json block", () => {
    expect(keys(scan("docs/note.md", '```json\n[{"answer": "invented"}]\n```\n'))).toContain("answer");
  });

  it("does not flag a TypeScript field in a fenced ts block", () => {
    // design-reference/VYVA_Codex_Brief_CheckIn_Flow.md line 43:
    // `answers: Record<string, string>` is indistinguishable from a YAML key,
    // and that folder is full of such interfaces. YAML matching in a document
    // is therefore scoped to fenced yaml blocks.
    const md = "```ts\ninterface CheckInFlowState {\n  answers: Record<string, string>;\n}\n```\n";
    expect(scan("design-reference/brief.md", md).size).toBe(0);
  });

  it("does not flag prose that happens to say answer", () => {
    expect(scan("docs/note.md", "the answer: it depends on context").size).toBe(0);
  });
});

/**
 * SCOPED ALLOWANCES — mutation tests.
 *
 * A scoped allowance excuses ONE signal, in ONE file, at ONE exact count, and
 * only while the value is still derived from the private source table. Every
 * test below breaks one of those conditions and requires the check to go red.
 *
 * Read `CLAUDE.md`: three checks in a row shipped claiming coverage they did
 * not have, each verified by running it and seeing green. So the positive
 * control is here too, but it is the failures that are the evidence.
 *
 * The fixtures mutate the REAL migration text read from disk. A hand-written
 * approximation would prove the logic and not the wiring, which is the lesson
 * the exportGuard doubles taught at some cost.
 */
describe("scoped allowances", () => {
  const MIGRATION = "migrations/0138_bc_release_reviewed_english_spoken_riddles.sql";
  const real = () => readFileSync(MIGRATION, "utf8");

  type Problem = { signal: string; detail: string };
  type Verdict = { excused: Set<string>; problems: Problem[]; matched: Set<number> };

  const judge = (path: string, text: string): Verdict =>
    evaluateScopedAllowances(path, text, findSignals(path, text)) as Verdict;

  it("the allowance list is well formed, and a reason is mandatory", () => {
    expect(validateAllowances()).toEqual([]);

    // A missing reason, a stub reason, a zero count, a signal outside SIGNALS
    // and a duplicate pair must each be rejected.
    expect(validateAllowances([{ path: "a.sql", signal: "answer_key", count: 1 }]).join(" "))
      .toMatch(/reason is required/);
    expect(validateAllowances([{ path: "a.sql", signal: "answer_key", count: 1, reason: "fine" }]).join(" "))
      .toMatch(/reason is required/);
    expect(validateAllowances([{ path: "a.sql", signal: "answer_key", count: 0, reason: "x".repeat(60) }]).join(" "))
      .toMatch(/count must be a positive integer/);
    expect(validateAllowances([{ path: "a.sql", signal: "not_a_signal", count: 1, reason: "x".repeat(60) }]).join(" "))
      .toMatch(/is not in SIGNALS/);
    expect(validateAllowances([
      { path: "a.sql", signal: "answer_key", count: 1, reason: "x".repeat(60) },
      { path: "a.sql", signal: "answer_key", count: 1, reason: "y".repeat(60) },
    ]).join(" ")).toMatch(/duplicate allowance/);
  });

  it("POSITIVE CONTROL: the migration as written is excused, with no problems", () => {
    const verdict = judge(MIGRATION, real());
    expect(verdict.excused.has("answer_key")).toBe(true);
    expect(verdict.problems).toEqual([]);
    expect([...verdict.matched]).toEqual([allowanceIndex(MIGRATION)]);
  });

  it("MUTATION 1 — a second answer_key occurrence is not excused", () => {
    // A second answer-bearing INSERT into the same table is a second place an
    // answer could be written, so the count must be exact rather than a floor.
    const mutated = real().replace(
      /insert into bc_editorial\.voice_practice_items/i,
      `insert into bc_editorial.voice_practice_items
  (id, version, seed_code, locale, activity_key, answer_key)
select gen_random_uuid(), 'x', 'y', 'en-GB', 'spoken_riddles', '{}'::jsonb;

insert into bc_editorial.voice_practice_items`,
    );
    const verdict = judge(MIGRATION, mutated);
    expect(verdict.excused.has("answer_key")).toBe(false);
    expect(verdict.problems[0].detail).toMatch(/appears 2 times, but the scoped allowance covers exactly 1/);
  });

  it("MUTATION 2 — accepted_answers in another INSERT is still caught", () => {
    // The allowance names one signal. Every other signal in the same file must
    // still answer for itself, or scoping would be a path exemption in disguise.
    const mutated = `${real()}

insert into public.some_leak (activity_key, accepted_answers)
select 'spoken_riddles', accepted_answers from bc_editorial.riddle_bank_items;
`;
    const found = findSignals(MIGRATION, mutated) as Found;
    expect(keys(found)).toContain("accepted_answers");

    const verdict = judge(MIGRATION, mutated);
    expect(verdict.excused.has("answer_key")).toBe(true);   // still excused
    expect(verdict.excused.has("accepted_answers")).toBe(false); // but this is not
  });

  it("MUTATION 3 — a literal primary/accept payload revokes the allowance", () => {
    // The reason the occurrence is harmless is that the values come from the
    // private table at execution time. Inline them and the reason is false.
    const mutated = real().replace(
      /jsonb_build_object\s*\(\s*'primary'\s*,\s*primary_answer\s*,\s*'accept'\s*,\s*to_jsonb\s*\(\s*accepted_answers\s*\)\s*\)/i,
      "jsonb_build_object('primary', 'an invented answer', 'accept', array['an invented answer'])",
    );
    const verdict = judge(MIGRATION, mutated);
    expect(verdict.excused.has("answer_key")).toBe(false);
    expect(verdict.problems[0].detail).toMatch(/no longer true: answer_key is still built from the source columns/);
    expect(verdict.problems[0].detail).toMatch(/now present: a literal primary answer/);
  });

  it("MUTATION 4 — the same file at another path is not excused, and the allowance goes stale", () => {
    const verdict = judge("migrations/9999_moved_elsewhere.sql", real());
    expect(verdict.excused.size).toBe(0);
    expect(verdict.matched.size).toBe(0); // nothing matched -> main() reports it stale
  });

  it("MUTATION 4b — the SAME FILENAME in another directory is not excused", () => {
    // The sharp case for exact-path matching. Mutation 4 changes the basename,
    // so a guard that compared basenames only would still pass it — this was a
    // real hole in these tests, found by weakening the guard on purpose.
    const verdict = judge(`docs/${MIGRATION.split("/").pop()}`, real());
    expect(verdict.excused.size).toBe(0);
    expect(verdict.matched.size).toBe(0);
  });

  it("MUTATION 5 — removing the occurrence makes the allowance stale, not silently fine", () => {
    // The dangerous shape: the allowance survives the thing it excused. Nothing
    // matches, so `matched` is empty and the run must fail on staleness.
    const mutated = real().replace(/\banswer_key\b/g, "payload_column");
    const found = findSignals(MIGRATION, mutated) as Found;
    expect(keys(found)).not.toContain("answer_key");

    const verdict = judge(MIGRATION, mutated);
    expect(verdict.matched.size).toBe(0);
  });

  it("MUTATION 6 — dropping the source table revokes the allowance", () => {
    // Condition 4 of the brief: the INSERT must keep sourcing from the private
    // table. A rewrite onto a public table is not covered by this allowance.
    const mutated = real().replace(/bc_editorial\.riddle_bank_items/g, "public.some_other_table");
    const verdict = judge(MIGRATION, mutated);
    expect(verdict.excused.has("answer_key")).toBe(false);
    expect(verdict.problems[0].detail).toMatch(/no longer true: the INSERT still sources its rows from bc_editorial\.riddle_bank_items/);
  });

  it("MUTATION 7 — a second answer-bearing FILE is not covered by this allowance", () => {
    const other = `
      insert into public.another_bank (activity_key, answer_key)
      select 'spoken_riddles', answer_key from bc_editorial.voice_practice_items;
    `;
    const verdict = judge("migrations/0139_another_release.sql", other);
    expect(verdict.excused.size).toBe(0);
    expect((findSignals("migrations/0139_another_release.sql", other) as Found).has("answer_key")).toBe(true);
  });
});

describe("Curious Minds participation allowance", () => {
  const MIGRATION = "migrations/0142_bc_release_curious_minds_participation.sql";
  const real = () => readFileSync(MIGRATION, "utf8");
  const judge = (text: string) =>
    evaluateScopedAllowances(MIGRATION, text, findSignals(MIGRATION, text));

  it("excuses exactly the constant participation marker", () => {
    const verdict = judge(real());
    expect(verdict.excused.has("answer_key")).toBe(true);
    expect(verdict.problems).toEqual([]);
    expect([...verdict.matched]).toEqual([allowanceIndex(MIGRATION)]);
  });

  it("revokes itself if answer-bearing hooks enter the source", () => {
    const mutated = real()
      .replace(/c\.kind='prompt'/g, "c.kind in ('prompt','hook')")
      .replace(/and c\.answer is null/g, "");
    const verdict = judge(mutated);
    expect(verdict.excused.has("answer_key")).toBe(false);
    expect(verdict.problems.map((p) => p.detail).join(" ")).toMatch(/open-ended prompt rows/);
    expect(verdict.problems.map((p) => p.detail).join(" ")).toMatch(/excludes every row carrying an answer/);
  });

  it("revokes itself if another field is added to the marker", () => {
    const mutated = real().replace(
      /jsonb_build_object\('participation',true\)/,
      "jsonb_build_object('participation',true,'answer','leak')",
    );
    const verdict = judge(mutated);
    expect(verdict.excused.has("answer_key")).toBe(false);
    expect(verdict.problems.map((p) => p.detail).join(" ")).toMatch(/additional fields/);
  });
});

/**
 * The real script, on a scratch repository. The pure function above proves the
 * logic; only running the executable proves it is wired into the walk, the
 * failure report and the exit code. `exportGuard` shipped two bypasses that its
 * injected doubles passed, so this is not belt-and-braces.
 */
describe("the real script, on a scratch repository", () => {
  const MIGRATION = "migrations/0138_bc_release_reviewed_english_spoken_riddles.sql";
  const script = path.resolve("scripts/check-content-exposure.mjs");
  let work: string;
  let repo: string;

  beforeEach(() => {
    work = mkdtempSync(path.join(tmpdir(), "exposure-"));
    repo = path.join(work, "repo");
    mkdirSync(path.join(repo, "migrations"), { recursive: true });
    mkdirSync(path.join(repo, "scripts"), { recursive: true });
    copyFileSync(script, path.join(repo, "scripts", "check-content-exposure.mjs"));
    const git = (...args: string[]) => execFileSync("git", ["-C", repo, ...args], { stdio: "ignore" });
    git("init", "-q");
    git("config", "user.email", "t@t.invalid");
    git("config", "user.name", "t");
  });

  afterEach(() => rmSync(work, { recursive: true, force: true }));

  /** @returns {status, output} of the real script run inside the scratch repo. */
  const run = (files: Record<string, string>) => {
    for (const [name, body] of Object.entries(files)) {
      writeFileSync(path.join(repo, name), body);
    }
    execFileSync("git", ["-C", repo, "add", "-A"], { stdio: "ignore" });
    try {
      const output = execFileSync("node", ["scripts/check-content-exposure.mjs"], {
        cwd: repo,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      });
      return { status: 0, output };
    } catch (error) {
      const failure = error as { status?: number; stdout?: string; stderr?: string };
      return {
        status: failure.status ?? 1,
        output: `${failure.stdout ?? ""}${failure.stderr ?? ""}`,
      };
    }
  };

  /**
   * Every scoped allowance must find its file, or the run fails on staleness.
   * Building this from SCOPED_ALLOWANCES rather than a hardcoded list means
   * adding an allowance does not silently break the positive control.
   */
  const allAllowanceFiles = (): Record<string, string> =>
    Object.fromEntries(
      (SCOPED_ALLOWANCES as { path: string }[]).map((a) => [a.path, readFileSync(a.path, "utf8")]),
    );

  it("exits 0 with every allowance's file present, as written", () => {
    const result = run(allAllowanceFiles());
    expect(result.status).toBe(0);
    expect(result.output).toMatch(/clean/);
    expect(result.output).toMatch(new RegExp(`${SCOPED_ALLOWANCES.length} scoped allowances`));
  });

  it("exits 1 when the occurrence is gone, naming the stale allowance", () => {
    const result = run({ ...allAllowanceFiles(),
      [MIGRATION]: readFileSync(MIGRATION, "utf8").replace(/\banswer_key\b/g, "payload_column"),
    });
    expect(result.status).toBe(1);
    expect(result.output).toMatch(/scoped allowances matched nothing/);
    expect(result.output).toMatch(/expected answer_key x1, found none/);
  });

  it("exits 1 on a second occurrence", () => {
    const body = readFileSync(MIGRATION, "utf8").replace(
      /insert into bc_editorial\.voice_practice_items/i,
      `insert into bc_editorial.voice_practice_items (id, answer_key)
select gen_random_uuid(), '{}'::jsonb;

insert into bc_editorial.voice_practice_items`,
    );
    const result = run({ ...allAllowanceFiles(), [MIGRATION]: body });
    expect(result.status).toBe(1);
    expect(result.output).toMatch(/appears 2 times/);
  });

  it("exits 1 on a literal payload", () => {
    const body = readFileSync(MIGRATION, "utf8").replace(
      /jsonb_build_object\s*\(\s*'primary'\s*,\s*primary_answer\s*,\s*'accept'\s*,\s*to_jsonb\s*\(\s*accepted_answers\s*\)\s*\)/i,
      "jsonb_build_object('primary', 'an invented answer', 'accept', array['an invented answer'])",
    );
    const result = run({ ...allAllowanceFiles(), [MIGRATION]: body });
    expect(result.status).toBe(1);
    expect(result.output).toMatch(/literal primary answer/);
  });

  it("exits 1 when a same-named copy sits in another directory", () => {
    mkdirSync(path.join(repo, "docs"), { recursive: true });
    const result = run({ ...allAllowanceFiles(),
      [`docs/${MIGRATION.split("/").pop()}`]: readFileSync(MIGRATION, "utf8"),
    });
    expect(result.status).toBe(1);
    expect(result.output).toMatch(/docs\/0138_/);
  });

  it("exits 1 when the migration is moved to another path", () => {
    const result = run({ "migrations/9999_moved.sql": readFileSync(MIGRATION, "utf8") });
    expect(result.status).toBe(1);
    expect(result.output).toMatch(/9999_moved\.sql/);
    expect(result.output).toMatch(/scoped allowances matched nothing/);
  });
});
