import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The review queue the scorer's `needs_review` flag never had.
 *
 * `buildScoredResponseData` writes `needs_review` and `scoring_flags` into the
 * `response_data` JSONB, and before migration 0127 neither was a column or
 * indexed — so "a human should look at this one" could only be found by
 * reading every response row. These assert the two queries this route issues
 * and that they stay on the indexed predicates.
 *
 * Read-only by design: what a human DOES about a flagged response is a content
 * or scoring decision that is not yet made, and what should act on a PHQ-2
 * `threshold_met` is a clinical one. The route surfaces; it does not act.
 *
 * The pool is mocked, so these prove the statements issued. The generated
 * column and both indexes were verified against the real Development table in
 * a rolled-back transaction: queue depth 1, threshold hits 1, two unflagged
 * (including a row with no `needs_review` key at all, which coalesces false).
 */

const db = vi.hoisted(() => ({
  pool: { query: vi.fn(), connect: vi.fn() },
}));
vi.mock("../db.js", () => db);

vi.mock("../lib/cognitiveAssessmentReadiness.js", () => ({
  loadCognitiveAssessmentReadiness: vi.fn(async () => ({ taskDefinitions: { ready: true }, languages: [] })),
}));
vi.mock("../services/communicationDispatcher.js", () => ({
  dispatchCommunicationsByIds: vi.fn(async () => undefined),
}));
vi.mock("../services/cognitiveAssessmentReminders.js", () => ({
  queueCognitiveAssessmentTestReminder: vi.fn(async () => undefined),
}));

import router from "./adminCognitiveAssessment.js";

function app() {
  const server = express();
  server.use(express.json());
  server.use("/api/admin/cognitive-assessment", router);
  return server;
}

const flat = (sql: unknown) => String(sql).replace(/\s+/g, " ").trim();
const isListQuery = (sql: string) => /limit \$/.test(sql) && /offset \$/.test(sql);
const isCountQuery = (sql: string) => /count\(\*\)::text as total/.test(sql);

function callMatching(match: (sql: string) => boolean) {
  const call = db.pool.query.mock.calls.find(([sql]) => match(flat(sql)));
  return call ? { sql: flat(call[0]), params: (call[1] ?? []) as unknown[] } : null;
}

const FLAGGED = {
  id: "aaaaaaaa-1111-4111-8111-111111111111",
  session_id: "bbbbbbbb-2222-4222-8222-222222222222",
  user_id: "member-1",
  task_definition_id: "similarities",
  language: "en",
  completed_at: new Date("2026-06-01T09:18:00.000Z"),
  item_bank_id: "cccccccc-3333-4333-8333-333333333333",
  rotation_form_id: null,
  response_data: {
    answers: ["they are round"],
    score: 0,
    max_score: 8,
    scoring_method: "similarity_match",
    scoring_version: "v2",
    needs_review: true,
    scoring_flags: ["unmatched_answers"],
  },
};

function respond(items: unknown[], total: number) {
  db.pool.query.mockImplementation(async (sql: unknown) => {
    const text = flat(sql);
    if (isCountQuery(text)) return { rows: [{ total: String(total) }] };
    if (isListQuery(text)) return { rows: items };
    return { rows: [] };
  });
}

beforeEach(() => {
  db.pool.query.mockReset();
});

describe("GET /review-queue", () => {
  it("reads the flagged responses off the indexed predicate", async () => {
    respond([FLAGGED], 1);

    const response = await request(app())
      .get("/api/admin/cognitive-assessment/review-queue")
      .expect(200);

    const list = callMatching(isListQuery);
    // `r.needs_review` and not a JSONB expression: the partial index from
    // migration 0127 is on the column, so a `response_data->>'needs_review'`
    // predicate here would scan the table and quietly undo the point.
    expect(list!.sql, "the queue is not reading the generated column").toMatch(/where r\.needs_review/);
    expect(list!.sql, "the queue is filtering JSONB instead of the indexed column")
      .not.toMatch(/where \(?r\.response_data ->> 'needs_review'/);
    expect(list!.params).toEqual([50, 0]);
    expect(response.body.filter).toEqual({ kind: "needs_review" });
    expect(response.body.total).toBe(1);
  });

  it("surfaces the scorer's verdict and the member's own answer", async () => {
    // A human adjudicating needs both the verdict and what was actually said,
    // plus which content item was served — the answer cannot be judged without
    // knowing the prompt it answered.
    respond([FLAGGED], 1);

    const response = await request(app())
      .get("/api/admin/cognitive-assessment/review-queue")
      .expect(200);

    expect(response.body.items[0]).toMatchObject({
      responseId: FLAGGED.id,
      sessionId: FLAGGED.session_id,
      userId: "member-1",
      taskDefinitionId: "similarities",
      score: 0,
      maxScore: 8,
      scoringMethod: "similarity_match",
      scoringFlags: ["unmatched_answers"],
      itemBankId: FLAGGED.item_bank_id,
      completedAt: "2026-06-01T09:18:00.000Z",
    });
    expect(response.body.items[0].responseData.answers).toEqual(["they are round"]);
  });

  it("filters by one scoring flag through the containment index", async () => {
    // How a `threshold_met` row gets found without this route deciding what
    // acts on it. `@>` is what the jsonb_path_ops GIN index answers.
    respond([], 0);

    await request(app())
      .get("/api/admin/cognitive-assessment/review-queue?flag=threshold_met")
      .expect(200);

    const list = callMatching(isListQuery);
    expect(list!.sql).toMatch(/where \(r\.response_data -> 'scoring_flags'\) @> \$1::jsonb/);
    // JSON-encoded, so the parameter is a jsonb scalar the index can match,
    // not a bare word Postgres would reject.
    expect(list!.params).toEqual(['"threshold_met"', 50, 0]);
  });

  it("does not mix the queue with a flag filter", async () => {
    // Two different questions. A query that was `needs_review OR flag` would
    // report a count nobody could interpret.
    respond([], 0);

    await request(app())
      .get("/api/admin/cognitive-assessment/review-queue?flag=scoring_error")
      .expect(200);

    const list = callMatching(isListQuery);
    expect(list!.sql).not.toMatch(/needs_review/);
    const count = callMatching(isCountQuery);
    expect(count!.sql).not.toMatch(/needs_review/);
    // The count must carry the same predicate as the list, or the queue depth
    // describes a different set than the rows shown.
    expect(count!.params).toEqual(['"scoring_error"']);
  });

  it("counts the whole set, not the page", async () => {
    respond([FLAGGED], 137);

    const response = await request(app())
      .get("/api/admin/cognitive-assessment/review-queue?limit=1&offset=10")
      .expect(200);

    const count = callMatching(isCountQuery);
    expect(count!.sql, "the count is paginated, so it can only ever report the page size")
      .not.toMatch(/limit|offset/);
    expect(response.body).toMatchObject({ total: 137, limit: 1, offset: 10 });
    expect(callMatching(isListQuery)!.params).toEqual([1, 10]);
  });

  it("refuses a limit outside the allowed range", async () => {
    respond([], 0);

    await request(app())
      .get("/api/admin/cognitive-assessment/review-queue?limit=5000")
      .expect(400);

    expect(db.pool.query, "an unbounded page reached the database").not.toHaveBeenCalled();
  });
});
