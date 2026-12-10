import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const migrationSql = readFileSync(
  join(process.cwd(), "migrations/0135_cc_session_digit_trials.sql"),
  "utf8",
);

/**
 * The invariants Stage 0b depends on are declared in the database, not in the
 * route.
 *
 * An earlier design carried the digit-span ladder position in the request and
 * re-derived it. That cannot work: a client-supplied history is an assertion,
 * not proof — it can fabricate earlier correct trials, replay an issued trial,
 * or take several attempts at the same rung. Each assertion below pins one of
 * the database guarantees that replace that trust.
 *
 * This runs in the `shared` vitest project, which CI does run.
 */

describe("digit span trial state migration", () => {
  it("stores trial identity and a verdict, never the sequence or the answer", () => {
    // `sequence_index` points into the immutable pin; the server resolves the
    // digits when it needs them, so the table is safe even if its rows leak.
    expect(migrationSql).toContain("sequence_index     smallint    not null");
    expect(migrationSql).toMatch(/\bcorrect\s+boolean/);

    // No sequence, no expected answer, no member response, anywhere.
    expect(migrationSql).not.toMatch(/\bsequences?\s+text/i);
    expect(migrationSql).not.toMatch(/\bexpected\w*\s+text/i);
    expect(migrationSql).not.toMatch(/\banswer_digits\b/i);
    expect(migrationSql).not.toMatch(/\banswer\s+text/i);
  });

  it("ties user, session and pin together in the database, not in route filters", () => {
    // Route filtering alone is not enough: these are real foreign keys, and
    // they need the two additive unique constraints below to reference.
    expect(migrationSql).toContain("cc_sessions_id_user_id_key unique (id, user_id)");
    expect(migrationSql).toContain("unique (id, session_id, task_definition_id)");

    expect(migrationSql).toContain("foreign key (session_id, user_id)");
    expect(migrationSql).toContain("references public.cc_sessions (id, user_id)");

    expect(migrationSql).toContain("foreign key (served_content_id, session_id, task_definition_id)");
    expect(migrationSql).toContain(
      "references public.cc_session_served_content (id, session_id, task_definition_id)",
    );
  });

  it("cannot create a second attempt at the same rung", () => {
    // The guarantee behind "repeated requests are idempotent and cannot create
    // extra attempts": a duplicate issuance conflicts instead of inserting.
    expect(migrationSql).toContain("unique (session_id, direction, length, attempt)");
    // And one ordering per session, so "the next trial" is a single row.
    expect(migrationSql).toContain("unique (session_id, ordinal)");
    expect(migrationSql).toContain("check (attempt in (1, 2))");
  });

  it("declares every range check", () => {
    expect(migrationSql).toContain("check (length > 0)");
    expect(migrationSql).toContain("check (ordinal >= 0)");
    expect(migrationSql).toContain("check (sequence_index >= 0)");
    expect(migrationSql).toContain("check (direction in ('forward', 'backward'))");
    expect(migrationSql).toContain("check (task_definition_id = 'digit_span')");
  });

  it("forbids answered-without-a-verdict and scored-without-an-answer", () => {
    // Either outstanding or scored. Never a lost score, never an invented one.
    expect(migrationSql).toContain("check ((answered_at is null) = (correct is null))");
  });

  it("freezes trial identity after issuance with a trigger, since CHECK cannot see OLD", () => {
    expect(migrationSql).toContain("create or replace function public.cc_digit_trials_immutable()");
    expect(migrationSql).toContain("before update on public.cc_session_digit_trials");
    for (const column of [
      "user_id", "session_id", "served_content_id", "task_definition_id",
      "direction", "length", "attempt", "ordinal", "sequence_index", "issued_at",
    ]) {
      expect(migrationSql, `${column} must be frozen after issuance`)
        .toContain(`new.${column}`);
    }
    // A consumed trial stays consumed, as a backstop to the conditional update.
    expect(migrationSql).toContain("was already answered");
  });

  it("indexes exactly the lookup POST /current performs", () => {
    expect(migrationSql).toContain("cc_digit_trials_outstanding_idx");
    expect(migrationSql).toContain("where answered_at is null");
  });

  it("enables RLS with no policies, as every application table here does", () => {
    expect(migrationSql).toContain("alter table public.cc_session_digit_trials enable row level security");
    expect(migrationSql).not.toMatch(/\bcreate policy\b/i);
  });

  it("follows the UID rule: profiles(id) as TEXT, never auth.users", () => {
    expect(migrationSql).toContain("user_id            text        not null references public.profiles(id) on delete cascade");
    expect(migrationSql).not.toMatch(/auth\.users/i);
    expect(migrationSql).not.toMatch(/auth\.uid\(\)/i);
  });

  it("is additive and value-free", () => {
    // Schema and invariants only — no content, and nothing destructive.
    expect(migrationSql).not.toMatch(/\bdrop table\b/i);
    expect(migrationSql).not.toMatch(/\bdelete from\b/i);
    expect(migrationSql).not.toMatch(/\btruncate\b/i);
    expect(migrationSql).not.toMatch(/\bupdate public\./i);
    // The only INSERT-shaped word allowed is none at all.
    expect(migrationSql).not.toMatch(/\binsert into\b/i);
    // No digit sequences, clock times or other stimulus values smuggled in.
    expect(migrationSql).not.toMatch(/\d-\d-\d/);
    expect(migrationSql).not.toMatch(/\b\d{1,2}:\d{2}\b/);
    // The two ALTERs it does make are the unique constraints the FKs need.
    const alters = migrationSql.match(/alter table public\.\w+/gi) ?? [];
    expect(new Set(alters.map((a) => a.toLowerCase()))).toEqual(new Set([
      "alter table public.cc_sessions",
      "alter table public.cc_session_served_content",
      "alter table public.cc_session_digit_trials",
    ]));
  });
});
