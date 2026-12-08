/**
 * Where a content export may be written.
 *
 * WHY THIS EXISTS
 *
 * `scripts/export-cc-content-audit.mjs` wrote its export into `docs/audits/`,
 * which is tracked, and its closing line told the operator to "commit it".
 * That export carries the Cognitive Compass scoring key — story idea units,
 * the similarities answer examples, the semantic-fluency acceptable-response
 * reference. This repository is public, and deleting a committed blob does not
 * undo publishing it: GitHub keeps the blob and the pull-request ref until
 * Support purges them.
 *
 * So the destination is checked before the database is touched, and anything
 * git would track is refused.
 *
 * WHY NOT RELY ON check-content-exposure
 *
 * Because it does not catch this export. Verified: none of the export's
 * answer-bearing key names — `idea_units`, `abstract_answer_examples`,
 * `concrete_answer_examples`, `scoring_rubric`,
 * `acceptable_responses_reference` — is in that check's SIGNALS list, so a
 * committed export passes it green. And it could never catch all of it by key
 * name anyway: a story's text sits under `body` and `title`, which cannot be
 * signal words without firing on everything.
 *
 * That asymmetry is the whole argument for this module. The exposure check is
 * a net under the tree; this is a lock on the door. The lock is the part that
 * actually holds — which is why the two ways past it, both found by review on
 * #1369, are called out at the point that closes them.
 *
 * WHY IT ASKS GIT
 *
 * Maintaining a list of unsafe paths here means the list and `.gitignore`
 * drift apart, and the drift is silent. Git already knows the answer.
 */

import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import path from "node:path";

/**
 * Decide whether the given files may be written.
 *
 * Pure: every effect is injected, so each branch below is testable without a
 * repository, a filesystem or a git binary.
 *
 * @param {string} dir Absolute destination directory.
 * @param {object} io
 * @param {() => string | null} io.repoRoot Absolute path of the enclosing
 *   repository's top level, or null when there is no repository.
 * @param {(p: string, root: string) => boolean} io.isIgnored Whether the
 *   repository at `root` ignores a path.
 * @param {(p: string) => string} io.realPath Resolve symlinks, tolerating a
 *   path whose final segments do not exist yet.
 * @param {string[]} filenames The exact basenames that will be written. Required
 *   and non-empty: see the note on probes below.
 * @returns {{ ok: true, why: string } | { ok: false, why: string }}
 */
export function classifyDestination(dir, { repoRoot, isIgnored, realPath }, filenames) {
  if (!Array.isArray(filenames) || filenames.length === 0) {
    // Not a soft failure. A guard asked "is this directory safe?" without
    // being told what will land in it has to answer from something, and
    // anything it invents is the probe bug below.
    throw new Error("classifyDestination: filenames is required and must not be empty");
  }

  const rawRoot = repoRoot();

  // No repository means nothing can be committed from here.
  if (!rawRoot) return { ok: true, why: "not inside a git repository" };

  // Resolve symlinks on BOTH sides before comparing.
  //
  // A lexical comparison is not enough: `--out /tmp/x`, where /tmp/x is a
  // symlink to <repo>/docs/audits, compares as outside the repository while
  // `writeFileSync` follows the link and writes the scoring key straight into
  // the tracked tree. Reproduced on #1369 — the guard returned
  // `{ ok: true, why: "outside the repository" }` for exactly that setup.
  //
  // The root is resolved too, so the two sides are comparable on systems where
  // a path is itself reached through a link (/tmp -> /private/tmp on macOS).
  const root = realPath(rawRoot);
  const resolved = realPath(dir);

  // Outside the repository is the documented escape hatch (`--out /tmp/x`).
  //
  // Decided by comparing paths, NOT by reading git's error. Asking
  // `git check-ignore` about an external path exits 128 — the same code it
  // uses for other failures — and the message is wording we would then be
  // parsing. An earlier version treated every non-zero exit as "unsafe",
  // which refused the one destination its own error message recommended.
  const relative = path.relative(root, resolved);
  if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    return { ok: true, why: "outside the repository" };
  }

  // Inside the repository: every file that will be written must be ignored.
  //
  // The files themselves are asked about, by name. An earlier version asked
  // about a hidden `.exportguard-probe` instead, which an operator's `.*`
  // ignore rule matches while leaving `cc-content-export-en.json` perfectly
  // trackable — so the guard reported "gitignored" and waved the scoring key
  // into a committable directory. Reproduced on #1369. A probe only ever
  // answers for itself.
  const exposed = filenames.filter((name) => !isIgnored(path.join(resolved, name), root));
  if (exposed.length === 0) return { ok: true, why: "gitignored" };

  const where = relative === "" ? "the repository root" : relative;
  return {
    ok: false,
    why: `is tracked by git (${where}) — ${exposed.join(", ")} would not be ignored`,
  };
}

/** Real lookups for `classifyDestination`. */
export const gitIo = {
  repoRoot() {
    try {
      return execFileSync("git", ["rev-parse", "--show-toplevel"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim() || null;
    } catch {
      return null;
    }
  },

  /**
   * `-C root` matters: the question is whether the repository we just compared
   * the path against ignores it, not whether whichever repository the process
   * happens to be sitting in does. Without it, a path inside repository A is
   * asked of repository B, which answers 128 (outside its tree) and so reads
   * as "not ignored" — safe here, but for the wrong reason, and the reverse
   * mistake would be a false pass.
   */
  isIgnored(target, root) {
    try {
      execFileSync("git", ["-C", root, "check-ignore", "-q", "--no-index", target], {
        stdio: "ignore",
      });
      return true; // exit 0 — ignored
    } catch {
      return false; // exit 1 (not ignored) or 128 (error); neither is a yes
    }
  },

  /**
   * Resolve symlinks as far as the path exists, then re-append the rest.
   *
   * `realpathSync` throws on a path whose tail does not exist, and the
   * destination usually does not exist yet — it is about to be created. So
   * walk up to the deepest existing ancestor, resolve that, and put the
   * missing segments back. A link anywhere along the existing part is
   * therefore still followed, which is the whole point.
   */
  realPath(target) {
    const tail = [];
    let current = path.resolve(target);
    for (;;) {
      try {
        return path.join(realpathSync(current), ...tail);
      } catch {
        const parent = path.dirname(current);
        if (parent === current) return path.resolve(target); // nothing exists; lexical is all there is
        tail.unshift(path.basename(current));
        current = parent;
      }
    }
  },
};

/**
 * Refuse to continue unless `filenames` may be written into `dir`.
 *
 * Exits the process rather than throwing: the callers are one-shot scripts,
 * and the point is to stop before connecting to the database.
 *
 * @param {string} dir Absolute destination directory.
 * @param {string} what One line naming what the export contains, for the message.
 * @param {string[]} filenames The exact basenames that will be written.
 * @param {object} [io] Override for tests.
 */
export function assertSafeDestination(dir, what, filenames, io = gitIo) {
  const verdict = classifyDestination(dir, io, filenames);
  if (verdict.ok) return verdict;

  console.error(`✗ refusing to write to ${dir} — it ${verdict.why}.`);
  console.error("");
  console.error(`  This export contains ${what}, and this repository is public.`);
  console.error("  Deleting a committed blob does not undo publishing it: GitHub keeps the");
  console.error("  blob and the pull-request ref until Support purges them.");
  console.error("");
  console.error("  Write to .review-exports/ (the default), or pass --out with a path");
  console.error("  outside the repository.");
  process.exit(1);
}
