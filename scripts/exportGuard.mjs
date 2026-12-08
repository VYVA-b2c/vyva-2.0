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
 * actually holds.
 *
 * WHY IT ASKS GIT
 *
 * Maintaining a list of unsafe paths here means the list and `.gitignore`
 * drift apart, and the drift is silent. Git already knows the answer.
 */

import { execFileSync } from "node:child_process";
import path from "node:path";

/**
 * Decide whether `dir` may receive an answer-bearing export.
 *
 * Pure: every effect is injected, so the three branches below are testable
 * without a repository, a filesystem or a git binary.
 *
 * @param {string} dir Absolute destination directory.
 * @param {object} io
 * @param {() => string | null} io.repoRoot Absolute path of the enclosing
 *   repository's top level, or null when there is no repository.
 * @param {(probe: string) => boolean} io.isIgnored Whether git ignores a path.
 * @returns {{ ok: true, why: string } | { ok: false, why: string }}
 */
export function classifyDestination(dir, { repoRoot, isIgnored }) {
  const root = repoRoot();

  // No repository means nothing can be committed from here.
  if (!root) return { ok: true, why: "not inside a git repository" };

  // Outside the repository is the documented escape hatch (`--out /tmp/x`).
  //
  // This is decided by comparing paths, NOT by reading git's error. Asking
  // `git check-ignore` about an external path exits 128 — the same code it
  // uses for other failures — and the message is wording we would then be
  // parsing. An earlier version treated every non-zero exit as "unsafe",
  // which refused the one destination its own error message recommended.
  const relative = path.relative(root, dir);
  if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    return { ok: true, why: "outside the repository" };
  }

  // Inside the repository: only a gitignored path will do. The probe is a file
  // inside `dir` rather than `dir` itself, because that is what actually gets
  // written, and because a trailing-slash pattern in .gitignore is matched
  // more reliably against a path under the directory than against the bare
  // directory name.
  const probe = path.join(dir, ".exportguard-probe");
  if (isIgnored(probe)) return { ok: true, why: "gitignored" };

  return {
    ok: false,
    why: relative === "" ? "is the repository root" : `is tracked by git (${relative})`,
  };
}

/** Real git lookups for `classifyDestination`. */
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
  isIgnored(probe) {
    try {
      execFileSync("git", ["check-ignore", "-q", "--no-index", probe], { stdio: "ignore" });
      return true; // exit 0 — ignored
    } catch {
      return false; // exit 1 (not ignored) or 128 (error); neither is a yes
    }
  },
};

/**
 * Refuse to continue unless `dir` may hold an answer-bearing export.
 *
 * Exits the process rather than throwing: the callers are one-shot scripts,
 * and the point is to stop before connecting to the database.
 *
 * @param {string} dir Absolute destination directory.
 * @param {string} what One line naming what the export contains, for the message.
 * @param {object} [io] Override for tests.
 */
export function assertSafeDestination(dir, what, io = gitIo) {
  const verdict = classifyDestination(dir, io);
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
