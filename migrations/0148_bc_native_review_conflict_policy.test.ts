import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  new URL("./0148_bc_native_review_conflict_policy.sql", import.meta.url),
  "utf8",
);

// 0148 is mostly prose: the conflict policy is argued in the header so it can
// be disagreed with. Assertions about what RUNS must therefore read the
// statements, not the comments. 0144's first "adds no grant" assertion matched
// its own sentence saying so, and would have passed a file that granted away
// the wall as long as it also claimed not to. Same trap, same guard.
const statements = sql
  .split("\n")
  .filter((line) => !/^\s*--/.test(line))
  .join("\n");

describe("0148 — native review conflict policy", () => {
  it("is additive: it replaces the view and creates or drops nothing", () => {
    expect(statements).toMatch(
      /create\s+or\s+replace\s+view\s+bc_editorial\.native_review_status/i,
    );
    // The table 0144 created is not touched. A drop here would discard
    // reviewer verdicts, and a create table would fight the applied migration.
    expect(statements).not.toMatch(/drop\s+(table|view|schema)/i);
    expect(statements).not.toMatch(/create\s+table/i);
    expect(statements).not.toMatch(/alter\s+table/i);
    expect(statements).not.toMatch(/truncate/i);
  });

  it("does not rename or re-apply 0144", () => {
    // 0144 is applied under tracking row 20261211054256. Renaming its file or
    // re-running its DDL here would detach it from that row.
    //
    // 0144's filename DOES appear in the preflight RAISE text ("Apply
    // 0144_bc_native_review_verdicts first"), which is a message and not a
    // rename, so this asserts on the constructs rather than the name.
    expect(statements).not.toMatch(
      /create\s+(or\s+replace\s+)?table\s+bc_editorial\.native_review_verdicts/i,
    );
    expect(statements).not.toMatch(/rename/i);
    expect(statements).not.toMatch(/schema_migrations/i);
  });

  it("fails closed: approval needs at least one verdict AND no dissent", () => {
    // The bug being fixed. bool_or(approved) is fail-OPEN: one approval beside
    // a rejection on the same wording read as approved.
    expect(statements).not.toMatch(/bool_or/i);
    // Unreviewed is not approved.
    expect(statements).toMatch(/coalesce\(cur\.verdicts,\s*0\)\s*>\s*0/i);
    // And a single dissent blocks it.
    expect(statements).toMatch(/coalesce\(cur\.dissents,\s*0\)\s*=\s*0/i);
  });

  it("counts both dissent verdict values, not just rejected", () => {
    // needs_change must block approval exactly as rejected does. Counting only
    // 'rejected' would let a "please reword this" sit under a sign-off.
    expect(statements).toMatch(
      /filter\s*\(\s*where\s+v\.verdict\s+in\s*\(\s*'needs_change'\s*,\s*'rejected'\s*\)\s*\)/i,
    );
  });

  it("keeps the lapse mechanism from 0144", () => {
    // Approval is pinned to the wording reviewed; editing the item moves
    // content_hash and the approval stops counting.
    expect(statements).toMatch(/v\.reviewed_hash\s*=\s*i\.content_hash/i);
    expect(statements).toMatch(/v\.reviewed_hash\s*<>\s*i\.content_hash/i);
    expect(statements).toMatch(/lapsed_approvals/i);
  });

  it("appends the new columns after lapsed_approvals", () => {
    // `create or replace view` cannot insert a column mid-list or rename one:
    // it fails with 42P16. Found in rehearsal against the live database. If
    // someone reorders these for readability, the migration stops applying.
    const lapsed = statements.indexOf("lapsed_approvals");
    const dissenting = statements.indexOf("dissenting_verdicts");
    const conflict = statements.indexOf("review_conflict");
    expect(lapsed).toBeGreaterThan(-1);
    expect(dissenting).toBeGreaterThan(lapsed);
    expect(conflict).toBeGreaterThan(lapsed);
  });

  it("surfaces a conflict rather than only suppressing it", () => {
    // A row where reviewers disagree has to be findable, or the fail-closed
    // behaviour just looks like "never approved" and nobody resolves it.
    expect(statements).toMatch(/as\s+review_conflict/i);
    expect(statements).toMatch(/as\s+dissenting_verdicts/i);
  });

  it("refuses to run if 0144's objects are absent", () => {
    // Applying this before 0144 must not quietly build a view over nothing.
    expect(statements).toMatch(/PREFLIGHT FAILED/);
    expect(statements).toMatch(
      /to_regclass\('bc_editorial\.native_review_verdicts'\)\s+is\s+null/i,
    );
    expect(statements).toMatch(
      /to_regclass\('bc_editorial\.native_review_status'\)\s+is\s+null/i,
    );
  });

  it("proves the policy in-database rather than asserting it in a comment", () => {
    // Each scenario raises on the wrong answer, so a re-run cannot report a
    // policy it does not implement.
    expect(statements).toMatch(
      /VERIFY FAILED: an item with no verdicts reads as approved/,
    );
    expect(statements).toMatch(
      /VERIFY FAILED: a single approval on the current wording did not approve/,
    );
    expect(statements).toMatch(
      /VERIFY FAILED: approval plus rejection on the same wording still reads as approved/,
    );
    expect(statements).toMatch(
      /VERIFY FAILED: approval plus needs_change still reads as approved/,
    );
    expect(statements).toMatch(
      /VERIFY FAILED: an approval against a superseded wording reads as approved/,
    );
  });

  it("asserts one row per editorial item", () => {
    // The view is a left join from voice_practice_items through two laterals.
    // A lateral that stopped aggregating would fan out and silently multiply
    // every item by its verdict count.
    expect(statements).toMatch(/it must be one row per item/i);
    expect(statements).toMatch(/left\s+join\s+lateral/i);
  });

  it("uses savepoint-free isolation and leaves no probe rows", () => {
    // PL/pgSQL cannot use SAVEPOINT / ROLLBACK TO SAVEPOINT, so the scenarios
    // isolate by deleting their own batch-tagged rows between them. The final
    // delete and residue check are what keep the verdict table as it was.
    expect(statements).not.toMatch(/\bsavepoint\b/i);
    expect(statements).toMatch(/migration-0148-probe/);
    expect(statements).toMatch(/VERIFY FAILED: % probe rows left behind/);
  });

  it("only ever deletes its own probe rows, narrowed three ways", () => {
    // A delete filtered by batch alone would still reach anything else ever
    // tagged with that batch. Every delete is pinned to the probe item, the
    // batch AND the three probe reviewer names, so it cannot touch a real
    // reviewer's verdict.
    const deletes = statements.match(/delete\s+from[\s\S]*?;/gi) ?? [];
    expect(deletes.length).toBeGreaterThan(0);
    for (const statement of deletes) {
      expect(statement).toMatch(/editorial_item_id\s*=\s*probe_item/i);
      expect(statement).toMatch(/batch\s*=\s*probe_batch/i);
      expect(statement).toMatch(/reviewer\s*=\s*any\(probe_reviewers\)/i);
    }
  });

  it("refuses to start if anything already carries the probe batch", () => {
    // Clearing rows of unknown provenance would be destroying data to make a
    // check pass. It raises instead, and names the batch so they can be found.
    expect(statements).toMatch(
      /row\(s\) already carry batch[\s\S]*?Refusing to clear rows this migration did not create/,
    );
    // And the guard must come before the first insert, or it guards nothing.
    const guard = statements.indexOf("already carry batch");
    const firstInsert = statements.search(
      /insert\s+into\s+bc_editorial\.native_review_verdicts/i,
    );
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(firstInsert);
  });

  it("runs in one transaction", () => {
    expect(statements).toMatch(/^\s*begin;/im);
    expect(statements).toMatch(/^\s*commit;/im);
  });
});
