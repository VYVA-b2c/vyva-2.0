import { describe, expect, it } from "vitest";
// @ts-expect-error — plain .mjs module, no type declarations.
import { classifyDestination, gitIo } from "./exportGuard.mjs";

/**
 * Where an answer-bearing export may be written.
 *
 * This is the lock on the door for `export-cc-content-audit.mjs`, whose output
 * carries the Cognitive Compass scoring key. `check-content-exposure` does not
 * catch that export — none of its answer-bearing key names is in that check's
 * SIGNALS list — so this refusal is the only thing standing between the export
 * and a public commit. It gets tested properly.
 *
 * Every case below was written against a deliberately broken classifier first,
 * because a guard verified only by watching it go green proves nothing:
 *
 *   * deleting the `isIgnored` branch makes "gitignored" fail;
 *   * returning `{ ok: true }` unconditionally makes all three refusals fail;
 *   * replacing the path comparison with a `try/catch` around `check-ignore`
 *     — the shape this replaced — makes "outside the repository" fail, which
 *     is exactly the bug it was written to kill;
 *   * dropping the `relative === ""` case makes the repo-root case report
 *     "tracked by git ()" instead of naming the root.
 */

type Verdict = { ok: boolean; why: string };

const io = (opts: { root?: string | null; ignored?: string[] }) => ({
  repoRoot: () => (opts.root === undefined ? "/repo" : opts.root),
  isIgnored: (probe: string) => (opts.ignored ?? []).some((p) => probe.startsWith(p)),
});

const classify = (dir: string, opts: Parameters<typeof io>[0] = {}): Verdict =>
  classifyDestination(dir, io(opts)) as Verdict;

describe("accepts the destinations that cannot reach a commit", () => {
  it("accepts a gitignored directory inside the repository", () => {
    const v = classify("/repo/.review-exports", { ignored: ["/repo/.review-exports"] });
    expect(v.ok).toBe(true);
    expect(v.why).toBe("gitignored");
  });

  it("accepts a path outside the repository", () => {
    // The documented `--out /tmp/x` escape hatch. `git check-ignore` exits 128
    // on an external path — the same code it uses for real failures — so this
    // is decided by comparing paths, not by reading git's error. The previous
    // shape refused the very destination its error message recommended.
    const v = classify("/tmp/x", { ignored: [] });
    expect(v.ok).toBe(true);
    expect(v.why).toBe("outside the repository");
  });

  it("accepts a sibling directory that merely shares a name prefix", () => {
    // `path.relative` is what makes this right: a naive `startsWith(root)`
    // would call /repo-backup an inside path and then refuse it.
    expect(classify("/repo-backup/out", { ignored: [] })).toMatchObject({
      ok: true,
      why: "outside the repository",
    });
  });

  it("accepts anywhere when there is no repository at all", () => {
    expect(classify("/anywhere", { root: null })).toMatchObject({ ok: true });
  });
});

describe("refuses the destinations git would track", () => {
  it("refuses a tracked directory and names it", () => {
    // The actual hazard: docs/audits/ is tracked, and the script used to write
    // the scoring key straight into it.
    const v = classify("/repo/docs/audits", { ignored: [] });
    expect(v.ok).toBe(false);
    expect(v.why).toContain("tracked by git");
    expect(v.why).toContain("docs/audits");
  });

  it("refuses the repository root", () => {
    const v = classify("/repo", { ignored: [] });
    expect(v.ok).toBe(false);
    expect(v.why).toBe("is the repository root");
  });

  it("refuses a directory whose parent is ignored but which is not", () => {
    // The probe has to sit INSIDE the destination. Checking the bare directory
    // name against a trailing-slash pattern is the unreliable direction.
    expect(classify("/repo/docs", { ignored: ["/repo/.review-exports"] }).ok).toBe(false);
  });

  it("refuses a nested path under a tracked directory", () => {
    expect(classify("/repo/docs/audits/2026", { ignored: [] }).ok).toBe(false);
  });
});

describe("the real git lookups agree with this repository's .gitignore", () => {
  // The branches above run on injected doubles, which proves the logic and not
  // the wiring. These two run the actual git calls, so a wrong flag or a
  // changed exit code is caught here rather than in production.
  it("reports .review-exports/ as ignored and docs/audits/ as not", () => {
    const root = gitIo.repoRoot();
    expect(root, "tests must run inside the repository").toBeTruthy();

    expect(gitIo.isIgnored(`${root}/.review-exports/.exportguard-probe`)).toBe(true);
    expect(gitIo.isIgnored(`${root}/docs/audits/.exportguard-probe`)).toBe(false);
  });

  it("classifies the two real directories the same way end to end", () => {
    const root = gitIo.repoRoot();
    expect(classifyDestination(`${root}/.review-exports`, gitIo)).toMatchObject({ ok: true });
    expect(classifyDestination(`${root}/docs/audits`, gitIo)).toMatchObject({ ok: false });
  });
});
