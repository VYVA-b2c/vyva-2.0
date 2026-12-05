import { describe, expect, it } from "vitest";
// @ts-expect-error - plain .mjs script, no declaration file
import { ALLOWED, findSignals, isScanned } from "./check-content-exposure.mjs";

type Found = Map<string, { count: number; firstLine: number }>;
const scan = (path: string, text: string): Found => findSignals(path, text) as Found;
const keys = (found: Found) => [...found.keys()].sort();

/**
 * Fixtures below are SHAPED like the content that reached the public tree but
 * carry no real answers: invented words, invented coordinates. The check has
 * to fire on the shape, and these must never become a reason to commit the
 * real thing in order to test it.
 */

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
