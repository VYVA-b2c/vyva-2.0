import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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
 *   * deleting the `isIgnored` filter makes "gitignored" fail;
 *   * returning `{ ok: true }` unconditionally makes all four refusals fail;
 *   * replacing the path comparison with a `try/catch` around `check-ignore`
 *     — the shape this replaced — makes "outside the repository" fail;
 *   * dropping `realPath` makes the symlink case fail;
 *   * asking about a fixed probe name instead of `filenames` makes the
 *     dotfile-rule case fail.
 *
 * The last two were real bypasses of the shipped guard, both found by review
 * on #1369 and both reproduced on a scratch repository before being fixed.
 * They have end-to-end cases at the bottom of this file as well as unit cases,
 * because the unit doubles are exactly what missed them the first time.
 */

type Verdict = { ok: boolean; why: string };

const EXPORT = "cc-content-export-en.json";

const io = (opts: { root?: string | null; ignored?: string[]; links?: Record<string, string> }) => ({
  repoRoot: () => (opts.root === undefined ? "/repo" : opts.root),
  isIgnored: (target: string, _root: string) => (opts.ignored ?? []).some((p) => target.startsWith(p)),
  realPath: (target: string) => {
    for (const [from, to] of Object.entries(opts.links ?? {})) {
      if (target === from || target.startsWith(`${from}${path.sep}`)) {
        return path.join(to, path.relative(from, target));
      }
    }
    return target;
  },
});

const classify = (
  dir: string,
  opts: Parameters<typeof io>[0] = {},
  filenames: string[] = [EXPORT],
): Verdict => classifyDestination(dir, io(opts), filenames) as Verdict;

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

  it("accepts a symlink that points to an ignored directory inside the repo", () => {
    // Resolving symlinks must not break the legitimate direction: a link into
    // .review-exports is still a safe destination.
    const v = classify("/tmp/link", {
      ignored: ["/repo/.review-exports"],
      links: { "/tmp/link": "/repo/.review-exports" },
    });
    expect(v).toMatchObject({ ok: true, why: "gitignored" });
  });
});

describe("refuses the destinations git would track", () => {
  it("refuses a tracked directory, naming it and the exposed file", () => {
    // The actual hazard: docs/audits/ is tracked, and the script used to write
    // the scoring key straight into it.
    const v = classify("/repo/docs/audits", { ignored: [] });
    expect(v.ok).toBe(false);
    expect(v.why).toContain("tracked by git");
    expect(v.why).toContain("docs/audits");
    expect(v.why).toContain(EXPORT);
  });

  it("refuses the repository root", () => {
    const v = classify("/repo", { ignored: [] });
    expect(v.ok).toBe(false);
    expect(v.why).toContain("the repository root");
  });

  it("refuses a nested path under a tracked directory", () => {
    expect(classify("/repo/docs/audits/2026", { ignored: [] }).ok).toBe(false);
  });

  it("refuses when ANY of the files to be written is trackable", () => {
    // Partial safety is not safety. One exposed file is the leak.
    const v = classify(
      "/repo/mixed",
      { ignored: ["/repo/mixed/safe.json"] },
      ["safe.json", "exposed.json"],
    );
    expect(v.ok).toBe(false);
    expect(v.why).toContain("exposed.json");
    expect(v.why).not.toContain("safe.json");
  });
});

describe("the two bypasses found on #1369", () => {
  it("asks about the real filename, not a hidden probe", () => {
    // An operator ignore rule of `.*` matches a dotfile probe while leaving
    // `cc-content-export-en.json` perfectly trackable. The shipped guard
    // checked `.exportguard-probe` and returned "gitignored" for a directory
    // that would have committed the scoring key.
    //
    // Here `ignored` covers only dot-prefixed paths, exactly as `.*` would.
    const dotfilesOnly = {
      repoRoot: () => "/repo",
      isIgnored: (target: string, _root: string) => path.basename(target).startsWith("."),
      realPath: (target: string) => target,
    };

    const v = classifyDestination("/repo/docs/audits", dotfilesOnly, [EXPORT]) as Verdict;
    expect(v.ok).toBe(false);
    expect(v.why).toContain(EXPORT);

    // And the probe the old version used would still have passed, which is
    // why the filename has to come from the caller.
    const probe = classifyDestination(
      "/repo/docs/audits",
      dotfilesOnly,
      [".exportguard-probe"],
    ) as Verdict;
    expect(probe.ok).toBe(true);
  });

  it("refuses to be asked about a directory with no filenames", () => {
    // The structural fix for the above: there is no default to fall back to.
    expect(() => classifyDestination("/repo/docs/audits", io({}), [])).toThrow(/filenames/);
    // @ts-expect-error — deliberately omitted, which is the case that mattered.
    expect(() => classifyDestination("/repo/docs/audits", io({}))).toThrow(/filenames/);
  });

  it("resolves a symlink that points back into the tracked tree", () => {
    // `--out /tmp/x` where /tmp/x -> <repo>/docs/audits. Lexically outside;
    // `writeFileSync` follows the link and writes into the tracked tree. The
    // shipped guard returned `{ ok: true, why: "outside the repository" }`.
    const v = classify("/tmp/x", { ignored: [], links: { "/tmp/x": "/repo/docs/audits" } });
    expect(v.ok).toBe(false);
    expect(v.why).toContain("docs/audits");
  });

  it("resolves a link on an ancestor, not just the final segment", () => {
    // The destination usually does not exist yet, so resolution has to work
    // from the deepest existing ancestor downwards.
    const v = classify("/tmp/x/nested/deeper", {
      ignored: [],
      links: { "/tmp/x": "/repo/docs" },
    });
    expect(v.ok).toBe(false);
    expect(v.why).toContain("docs");
  });
});

describe("the real lookups, on a scratch repository", () => {
  // The cases above run on injected doubles, which proves the logic and not
  // the wiring — and the doubles are precisely what let both #1369 bypasses
  // through. So the two bypasses are also reproduced against real git and a
  // real filesystem, where a wrong flag or a changed exit code shows up.
  let work: string;
  let repo: string;

  beforeAll(() => {
    work = mkdtempSync(path.join(tmpdir(), "exportguard-"));
    repo = path.join(work, "repo");
    mkdirSync(path.join(repo, "docs", "audits"), { recursive: true });
    mkdirSync(path.join(repo, ".review-exports"), { recursive: true });
    // `.*` is the operator rule that defeated the probe; `.review-exports/` is
    // this repository's real entry.
    writeFileSync(path.join(repo, ".gitignore"), ".*\n.review-exports/\n");
    const git = (...args: string[]) => execFileSync("git", ["-C", repo, ...args], { stdio: "ignore" });
    git("init", "-q");
    git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "init");
  });

  afterAll(() => rmSync(work, { recursive: true, force: true }));

  // `repoRoot` is overridden so the scratch repository is the one compared
  // against; `isIgnored` needs no override because it takes that root and runs
  // `git -C root`. Before it did, these cases asked vyva-2.0 about a /tmp path
  // and got 128 — a pass for the wrong reason, which is how the real end-to-end
  // case earned its place over the injected doubles.
  const realIo = () => ({ ...gitIo, repoRoot: () => repo });

  it("refuses docs/audits even though a .* rule ignores dotfiles there", () => {
    const v = classifyDestination(path.join(repo, "docs/audits"), realIo(), [EXPORT]) as Verdict;
    expect(v.ok).toBe(false);
    expect(v.why).toContain(EXPORT);
  });

  it("refuses a real symlink pointing back into docs/audits", () => {
    const link = path.join(work, "outlink");
    symlinkSync(path.join(repo, "docs", "audits"), link);
    const v = classifyDestination(link, realIo(), [EXPORT]) as Verdict;
    expect(v.ok).toBe(false);
    expect(v.why).toContain("docs/audits");
  });

  it("still accepts .review-exports/ and a genuinely external directory", () => {
    expect(classifyDestination(path.join(repo, ".review-exports"), realIo(), [EXPORT]))
      .toMatchObject({ ok: true, why: "gitignored" });

    const outside = path.join(work, "elsewhere");
    mkdirSync(outside, { recursive: true });
    expect(classifyDestination(outside, realIo(), [EXPORT]))
      .toMatchObject({ ok: true, why: "outside the repository" });
  });

  it("resolves a path whose final segments do not exist yet", () => {
    const v = classifyDestination(
      path.join(repo, "docs", "audits", "not", "created", "yet"),
      realIo(),
      [EXPORT],
    ) as Verdict;
    expect(v.ok).toBe(false);
  });
});

describe("this repository's own directories", () => {
  it("reports .review-exports/ as safe and docs/audits/ as not", () => {
    const root = gitIo.repoRoot();
    expect(root, "tests must run inside the repository").toBeTruthy();
    expect(classifyDestination(`${root}/.review-exports`, gitIo, [EXPORT]))
      .toMatchObject({ ok: true });
    expect(classifyDestination(`${root}/docs/audits`, gitIo, [EXPORT]))
      .toMatchObject({ ok: false });
  });
});
