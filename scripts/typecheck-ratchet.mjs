#!/usr/bin/env node
/**
 * Typechecks the whole repository and fails when a file gains an error.
 *
 * `npm run typecheck` used to be `tsc --noEmit` with no project argument,
 * which resolves to the root tsconfig.json — a solution file with `files: []`
 * and two references. Without `--build`, that checks NOTHING: it exits 0 in
 * silence. CI has been running it on every pull request, and every "typecheck
 * passed" on #1315 through #1333 was that silence.
 *
 * Underneath it, `server/` and `shared/` were covered by no config at all:
 * tsconfig.app.json includes only `src`, tsconfig.node.json only
 * `vite.config.ts`. Roughly half the codebase had never been typechecked.
 *
 * Turning real checking on reports about 3,200 pre-existing errors, so a
 * straight switch would make CI permanently red and teach everyone to ignore
 * it. Instead this records a per-file baseline and fails only on an increase.
 * Every file is therefore covered from today, new code is held to zero, and
 * the 3,200 can be paid down whenever rather than all at once.
 *
 * Why PER FILE and not a single total: a total lets one new error hide behind
 * one fix somewhere unrelated, which is exactly the kind of accounting that
 * produced the silent no-op in the first place. Counts rather than exact
 * messages because messages carry type names that churn on every refactor, and
 * a baseline that churns is a baseline people regenerate blindly.
 *
 *   npm run typecheck              check against the baseline
 *   npm run typecheck -- --update  rewrite the baseline (needs a reason in the PR)
 *   npm run typecheck -- --summary show the worst files
 */

import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

// Compile each cron entry separately so the full server cannot supply missing ambient types.
const PROJECTS = [
  "tsconfig.app.json",
  "tsconfig.server.json",
  "tsconfig.health-insights.json",
  "tsconfig.operations.json",
];
const BASELINE = "typecheck-baseline.json";
const TSC_BIN = fileURLToPath(new URL("../node_modules/typescript/bin/tsc", import.meta.url));


/** `path/to/file.ts(12,34): error TS2322: …` */
const LINE = /^(.+?)\((\d+),(\d+)\): error (TS\d+): (.*)$/;

/** Crashes that say nothing in tsc's diagnostic format. */
const FATAL = /FATAL ERROR|JavaScript heap out of memory|Killed|Segmentation fault|Aborted|Cannot find module 'typescript'/i;

/**
 * Decides whether a compiler run can be believed.
 *
 * This exists because the first version could not. It caught every non-zero
 * exit and treated the output as an ordinary result, so a compiler that died
 * without printing diagnostics — Node exhausting its heap on a 2,000-error
 * project is the realistic case — contributed zero errors. The ratchet then
 * exited 0 AND reported every file as improved, which would have invited an
 * `--update` that zeroed the whole baseline. A check written to end silent
 * no-ops had one inside it.
 *
 * The rule: a non-zero exit has to be ACCOUNTED FOR by diagnostics. tsc exits
 * 1 when it reports errors and 2 on some fatal configuration problems, and in
 * both cases it prints them in the format `LINE` matches. An exit with nothing
 * parsed is a crash, whatever the number, and so is any terminating signal.
 *
 * Pure, so the tests can drive every branch without a five-minute compile.
 */
export function classifyRun({ project, status, signal, output, diagnostics }) {
  if (signal) {
    return { ok: false, reason: `killed by ${signal}` };
  }
  if (FATAL.test(output)) {
    return { ok: false, reason: "the compiler reported a fatal error" };
  }
  if (status === 0) {
    return { ok: true };
  }
  if (status === null || status === undefined) {
    return { ok: false, reason: "the compiler did not report an exit status" };
  }
  if (diagnostics === 0) {
    return {
      ok: false,
      reason: `exited ${status} without printing a single TypeScript diagnostic, so its errors cannot be counted`,
    };
  }
  if (status > 2) {
    return { ok: false, reason: `exited ${status}, which tsc does not use for ordinary diagnostics` };
  }
  return { ok: true };
}

function run(project) {
  const result = spawnSync(process.execPath, [TSC_BIN, "--noEmit", "-p", project, "--pretty", "false"], {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });

  if (result.error) {
    throw new Error(`typecheck: could not run the compiler for ${project}: ${result.error.message}`);
  }

  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  // Counted here, before the output is trusted, because the decision below
  // turns on whether the exit status is explained by diagnostics.
  const diagnostics = output.split("\n").filter((line) => LINE.test(line.trim())).length;

  const verdict = classifyRun({ project, status: result.status, signal: result.signal, output, diagnostics });
  if (!verdict.ok) {
    throw new Error(
      `typecheck: the compiler run for ${project} cannot be trusted — ${verdict.reason}.\n\n` +
      `Refusing to report a count that would be wrong. Last output:\n${output.slice(-2000) || "(none)"}`,
    );
  }
  return output;
}

/**
 * Counts errors per file across several tsc runs, deduplicating by position.
 *
 * The two projects overlap: a file under `src` that imports from `server/` or
 * `shared/` pulls those files into the app program, so tsc reports their
 * errors under both projects. Counting raw lines double-counted the two worst
 * files — socialGameRounds.ts as 1258 rather than 629 — and would make a
 * single fix look like two.
 *
 * Separated from the tsc invocation so it can be tested without running a
 * five-minute compile.
 */
export function parseTscOutput(outputs) {
  const seen = new Set();
  const perFile = new Map();
  const codes = new Map();
  let unparsed = 0;

  for (const output of outputs) {
    for (const line of output.split("\n")) {
      if (!line.includes(": error TS")) continue;
      const match = LINE.exec(line.trim());
      if (!match) {
        unparsed += 1;
        continue;
      }
      const [, file, row, col, code] = match;
      const fingerprint = `${file}:${row}:${col}:${code}`;
      if (seen.has(fingerprint)) continue;
      seen.add(fingerprint);
      perFile.set(file, (perFile.get(file) ?? 0) + 1);
      codes.set(code, (codes.get(code) ?? 0) + 1);
    }
  }
  return { perFile, codes, unparsed };
}

/** Compares a fresh count against the baseline. Pure, so it is testable. */
export function compare(perFile, baselineFiles) {
  const allowed = new Map(Object.entries(baselineFiles ?? {}));
  const regressions = [];
  for (const [file, n] of perFile) {
    const was = allowed.get(file) ?? 0;
    if (n > was) regressions.push({ file, was, now: n });
  }
  const improvements = [];
  for (const [file, was] of allowed) {
    const now = perFile.get(file) ?? 0;
    if (now < was) improvements.push({ file, was, now });
  }
  return { regressions, improvements };
}

function collect() {
  const outputs = [];
  for (const project of PROJECTS) {
    if (!existsSync(project)) throw new Error(`Missing ${project}`);
    outputs.push(run(project));
  }
  return parseTscOutput(outputs);
}

function main() {
  const args = new Set(process.argv.slice(2));
  const updating = args.has("--update");
  const summarising = args.has("--summary");

  const { perFile, codes, unparsed } = collect();
  const total = [...perFile.values()].reduce((sum, n) => sum + n, 0);

  if (unparsed > 0) {
    // A tsc output shape this cannot read would silently under-report, which is
    // the failure mode this whole script exists to end.
    console.error(`typecheck: ${unparsed} error line(s) could not be parsed. Refusing to report a count that may be wrong.`);
    return 2;
  }

  if (summarising) {
    console.log(`typecheck: ${total} errors across ${perFile.size} files\n`);
    console.log("Worst files:");
    for (const [file, n] of [...perFile].sort((a, b) => b[1] - a[1]).slice(0, 15)) {
      console.log(`  ${String(n).padStart(5)}  ${file}`);
    }
    console.log("\nMost common codes:");
    for (const [code, n] of [...codes].sort((a, b) => b[1] - a[1]).slice(0, 10)) {
      console.log(`  ${String(n).padStart(5)}  ${code}`);
    }
    return 0;
  }

  if (updating) {
    const sorted = Object.fromEntries([...perFile].sort(([a], [b]) => a.localeCompare(b)));
    writeFileSync(BASELINE, `${JSON.stringify({ total, files: sorted }, null, 2)}\n`);
    console.log(`typecheck: baseline written — ${total} errors across ${perFile.size} files.`);
    console.log("Commit it, and say in the PR why it moved.");
    return 0;
  }

  if (!existsSync(BASELINE)) {
    console.error(`typecheck: ${BASELINE} is missing. Generate it with: npm run typecheck -- --update`);
    return 2;
  }

  const baseline = JSON.parse(readFileSync(BASELINE, "utf8"));
  const { regressions, improvements } = compare(perFile, baseline.files);

  if (regressions.length > 0) {
    console.error("\ntypecheck FAILED — these files gained type errors:\n");
    for (const { file, was, now } of regressions.sort((a, b) => (b.now - b.was) - (a.now - a.was))) {
      console.error(`  ${file}`);
      console.error(`      ${was} → ${now}  (+${now - was})`);
    }
    console.error(`
  Run this to see them:

    npx tsc --noEmit -p tsconfig.app.json --pretty false | grep <file>
    npx tsc --noEmit -p tsconfig.server.json --pretty false | grep <file>

  Fix them. Updating the baseline to make this pass defeats the point — the
  baseline records debt that predates the check, not debt added after it.
  `);
    return 1;
  }

  console.log(`typecheck: no new type errors. ${total} pre-existing across ${perFile.size} files (baseline ${baseline.total}).`);

  if (improvements.length > 0) {
    const fixed = improvements.reduce((sum, item) => sum + (item.was - item.now), 0);
    console.log(`\n${fixed} error(s) fixed in ${improvements.length} file(s). Tighten the baseline with: npm run typecheck -- --update`);
    for (const { file, was, now } of improvements.sort((a, b) => (b.was - b.now) - (a.was - a.now)).slice(0, 10)) {
      console.log(`  ${file}: ${was} → ${now}`);
    }
  }
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exit(main());
  } catch (error) {
    // Exit 2, not 1: 1 means "you added type errors", 2 means "the check
    // itself could not run". Conflating them is how a broken check gets read
    // as a passing one.
    console.error(`\n${error.message}\n`);
    process.exit(2);
  }
}
