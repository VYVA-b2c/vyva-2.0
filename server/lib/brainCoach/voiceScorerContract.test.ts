import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ACTIVE_VOICE_QUESTION_SQL } from "./voiceSessions";

/**
 * `bc_activities.scoring_type` is metadata. The scorer contract is the
 * editorial row's `scorer_key` and `scorer_version`.
 *
 * WHY THIS TEST EXISTS
 *
 * `immediate_story_recall` declared `scoring_type = 'distinct_details'` — the
 * retired scorer generation — while every promoted row of it is
 * `role_responses` v3. Migration 0130 corrected the declaration. Before
 * changing it I had to establish that nothing read it, because a column that
 * looks like a scorer selector and sits next to a dispatcher is exactly the
 * kind of thing a later change starts gating on. At that point correcting the
 * value stops being a metadata edit and becomes a behaviour change, and the
 * 0130 correction would have silently switched story recall's scoring path.
 *
 * So this asserts the division of labour rather than the value:
 *
 *   - the runtime query gates on `scorer_key`, `scorer_version` and
 *     `engine_level`;
 *   - the runtime query does not mention `scoring_type`;
 *   - no application source file reads `scoring_type` at all.
 *
 * The third is the one with teeth. The first two only describe one SQL string;
 * a future gate would more likely appear in the engine path, the dispatcher or
 * a new reader. Scanning the tracked tree catches it wherever it lands, and
 * turns "nothing reads this column" from a claim I verified once by hand into
 * a claim that stays verified.
 *
 * `public.bc_content_drift` (migration 0130) is the column's only reader, and
 * deliberately: the view reports where the declaration and the editorial
 * scorer disagree, which gives an otherwise inert column a job. A view is not
 * a runtime path — it reports, it does not serve — so the scan allows
 * migrations.
 *
 * MUTATION-VERIFIED, per the hard rule that a guard is not verified until it
 * has failed on purpose. Each assertion was broken before being trusted:
 * dropping `scorer_version` from the SQL reddened the first; adding
 * `a.scoring_type` to its select list reddened the second; adding a
 * `scoring_type` read to `postgresStorage.ts` reddened the third, naming that
 * file. Recorded here because the fixture cannot prove its own sensitivity.
 */

const root = fileURLToPath(new URL("../../../", import.meta.url));

/**
 * Tracked source files that could carry a runtime read.
 *
 * Scoped to the four directories that can serve content. Migrations are
 * excluded because they declare the column and 0130's view reports on it, and
 * a view reports rather than serves. Config and tooling are excluded because
 * they cannot serve either — found the hard way: the comment explaining this
 * check in `vitest.config.ts` was itself flagged as a reader.
 */
function applicationSources(): string[] {
  const tracked = execFileSync("git", ["ls-files", "-z", "server", "src", "shared", "scripts"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  }).split("\0").filter(Boolean);

  return tracked.filter(
    (path) => /\.(ts|tsx|mjs|cjs|js|jsx)$/.test(path) && !path.endsWith("voiceScorerContract.test.ts"),
  );
}

/**
 * Comments stripped, string literals kept.
 *
 * A read of the column would appear inside a SQL string, a property access or
 * an identifier — all of which survive this. Prose about the column does not,
 * which matters: the whole point of 0130 is that this column's status should
 * be written down, and a check that fires on the explanation would make
 * documenting it impossible.
 */
function code(path: string): string {
  return readFileSync(root + path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

describe("voice scorer contract", () => {
  it("gates the served question on the editorial scorer, not on activity metadata", () => {
    // What decides whether a row may be served.
    expect(ACTIVE_VOICE_QUESTION_SQL, "scorer_key gate missing").toContain("i.scorer_key");
    expect(ACTIVE_VOICE_QUESTION_SQL, "scorer_version gate missing").toContain("i.scorer_version=3");
    expect(ACTIVE_VOICE_QUESTION_SQL, "role_responses not pinned to a version").toMatch(
      /scorer_key='role_responses' and i\.scorer_version=3/,
    );

    // The join that makes the voice path self-reconciling: a pointer whose
    // editorial row has lost its level cannot satisfy it, which is why none of
    // the 370 drifted story recall pointers are reachable here.
    expect(ACTIVE_VOICE_QUESTION_SQL, "engine_level join missing — drifted pointers become servable").toContain(
      "i.engine_level=c.level",
    );
  });

  it("does not read activity scoring_type when serving", () => {
    expect(
      ACTIVE_VOICE_QUESTION_SQL.includes("scoring_type"),
      "the runtime query now reads scoring_type: correcting that column is no longer a metadata-only change",
    ).toBe(false);
  });

  it("keeps scoring_type out of every application source file", () => {
    const readers = applicationSources().filter((path) => {
      try {
        return /scoring_type|scoringType/.test(code(path));
      } catch {
        return false;
      }
    });

    expect(
      readers,
      `scoring_type is activity metadata, not a scorer selector, and these files now reference it: ${readers.join(", ")}. ` +
        "If a gate on it is intended, the three stale declarations (word_order, target_count, opposites) have to be " +
        "corrected first — they disagree with their editorial rows, so gating on them would refuse servable content.",
    ).toEqual([]);
  });
});
