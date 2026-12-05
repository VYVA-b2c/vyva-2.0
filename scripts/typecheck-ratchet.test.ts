import { describe, expect, it } from "vitest";
// @ts-expect-error - plain .mjs script, no declaration file
import { classifyRun, compare, parseTscOutput } from "./typecheck-ratchet.mjs";

type Counts = Map<string, number>;
const parse = (outputs: string[]) =>
  parseTscOutput(outputs) as { perFile: Counts; codes: Counts; unparsed: number };
const check = (perFile: Counts, baseline: Record<string, number>) =>
  compare(perFile, baseline) as {
    regressions: { file: string; was: number; now: number }[];
    improvements: { file: string; was: number; now: number }[];
  };

const err = (file: string, row: number, col: number, code: string) =>
  `${file}(${row},${col}): error ${code}: Type 'string' is not assignable to type 'number'.`;

describe("parseTscOutput", () => {
  it("counts errors per file", () => {
    const { perFile, codes } = parse([
      [err("server/a.ts", 1, 1, "TS2322"), err("server/a.ts", 9, 4, "TS2322"), err("shared/b.ts", 3, 1, "TS2339")].join("\n"),
    ]);
    expect(perFile.get("server/a.ts")).toBe(2);
    expect(perFile.get("shared/b.ts")).toBe(1);
    expect(codes.get("TS2322")).toBe(2);
  });

  it("deduplicates an error reported by both projects", () => {
    // The real case: `src` imports from `server/`, so tsc pulls those files
    // into the app program and reports their errors twice. Before this,
    // socialGameRounds.ts counted 1258 instead of 629 and a single fix would
    // have shown as two.
    const sameError = err("server/lib/socialGameRounds.ts", 42, 7, "TS2739");
    const { perFile } = parse([sameError, sameError]);
    expect(perFile.get("server/lib/socialGameRounds.ts")).toBe(1);
  });

  it("keeps two errors that differ only by column", () => {
    const { perFile } = parse([
      [err("server/a.ts", 42, 7, "TS2739"), err("server/a.ts", 42, 19, "TS2739")].join("\n"),
    ]);
    expect(perFile.get("server/a.ts")).toBe(2);
  });

  it("ignores the indented explanation lines tsc emits under an error", () => {
    const output = [
      err("server/a.ts", 1, 1, "TS2322"),
      "  The expected type comes from property 'id'",
      "    which is declared here on type 'Row'",
    ].join("\n");
    const { perFile, unparsed } = parse([output]);
    expect(perFile.get("server/a.ts")).toBe(1);
    expect(unparsed).toBe(0);
  });

  it("counts a line it cannot parse rather than dropping it", () => {
    // Under-reporting is the exact failure this script exists to end, so an
    // unreadable line has to be loud. The CLI exits 2 when this is non-zero.
    const { unparsed } = parse(["something: error TS9999 in an unexpected shape"]);
    expect(unparsed).toBe(1);
  });

  it("handles a clean project", () => {
    expect(parse([""]).perFile.size).toBe(0);
  });
});

describe("compare", () => {
  it("fails a file that gained errors", () => {
    const { regressions } = check(new Map([["server/a.ts", 3]]), { "server/a.ts": 2 });
    expect(regressions).toEqual([{ file: "server/a.ts", was: 2, now: 3 }]);
  });

  it("fails a file that had none and now has one", () => {
    // New code is held to zero even though the repo carries 2,108 errors.
    const { regressions } = check(new Map([["server/new.ts", 1]]), {});
    expect(regressions).toEqual([{ file: "server/new.ts", was: 0, now: 1 }]);
  });

  it("passes a file that is unchanged", () => {
    const { regressions, improvements } = check(new Map([["server/a.ts", 2]]), { "server/a.ts": 2 });
    expect(regressions).toEqual([]);
    expect(improvements).toEqual([]);
  });

  it("reports an improvement without failing", () => {
    const { regressions, improvements } = check(new Map([["server/a.ts", 1]]), { "server/a.ts": 5 });
    expect(regressions).toEqual([]);
    expect(improvements).toEqual([{ file: "server/a.ts", was: 5, now: 1 }]);
  });

  it("does not let a fix elsewhere pay for a new error", () => {
    // The point of counting per file rather than one total: these two cancel
    // out to zero net change, and the regression must still fail.
    const { regressions, improvements } = check(
      new Map([["server/a.ts", 3], ["server/b.ts", 0]]),
      { "server/a.ts": 2, "server/b.ts": 1 },
    );
    expect(regressions).toEqual([{ file: "server/a.ts", was: 2, now: 3 }]);
    expect(improvements).toEqual([{ file: "server/b.ts", was: 1, now: 0 }]);
  });
});

describe("classifyRun — the compiler has to be believable", () => {
  const judge = (over: Partial<{ status: number | null; signal: string | null; output: string; diagnostics: number }>) =>
    classifyRun({ project: "tsconfig.app.json", status: 1, signal: null, output: "", diagnostics: 10, ...over }) as
      { ok: boolean; reason?: string };

  it("accepts a clean run", () => {
    expect(judge({ status: 0, diagnostics: 0 }).ok).toBe(true);
  });

  it("accepts the ordinary case: errors reported, exit 1", () => {
    expect(judge({ status: 1, diagnostics: 2108 }).ok).toBe(true);
  });

  it("rejects a heap crash that printed no diagnostics", () => {
    // The bug Codex found. The first version caught this, found no
    // diagnostics, counted zero errors for the project, exited 0, and
    // reported every file as improved - which would have invited an --update
    // that zeroed the whole baseline.
    const verdict = judge({
      status: 134,
      diagnostics: 0,
      output: "FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory",
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.reason).toContain("fatal");
  });

  it("rejects a non-zero exit with nothing parsed, whatever the number", () => {
    const verdict = judge({ status: 1, diagnostics: 0, output: "something went sideways" });
    expect(verdict.ok).toBe(false);
    expect(verdict.reason).toContain("without printing a single TypeScript diagnostic");
  });

  it("rejects a terminating signal even when diagnostics were printed", () => {
    // Partial output then death: the count would be short by an unknown
    // amount, which is worse than no count.
    expect(judge({ status: null, signal: "SIGKILL", diagnostics: 500 }).ok).toBe(false);
  });

  it("rejects an exit status tsc does not use for diagnostics", () => {
    expect(judge({ status: 7, diagnostics: 3 }).ok).toBe(false);
  });

  it("rejects a missing exit status", () => {
    expect(judge({ status: null, signal: null, diagnostics: 3 }).ok).toBe(false);
  });

  it("rejects a missing typescript install, which otherwise looks like zero errors", () => {
    const verdict = judge({ status: 1, diagnostics: 0, output: "Cannot find module 'typescript'" });
    expect(verdict.ok).toBe(false);
  });
});
