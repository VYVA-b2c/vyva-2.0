import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * `/history` must be able to answer "as of that check", not only "as of now".
 *
 * THE BUG
 *
 * `/reports/:sessionId` renders a check-in from whenever it happened, but the
 * report page had one history query and it always meant the latest window. So
 * `baselineBands`, `trendPoints`, `domainTrends` and `taskSignals` on a saved
 * report were computed from checks that happened AFTER it — including ones
 * that moved the very range the report claims to sit in. A member opening last
 * month's report read it against a band it never had.
 *
 * The cut belongs on the server, because the window is also what the 24-session
 * limit and the band arithmetic are applied to: filtering client-side would
 * leave the bands computed from the wrong population and merely hide the rows.
 *
 * The pool is mocked, so these assert the statements the route issues and the
 * parameters it issues them with. The SQL semantics are verified against the
 * database separately.
 */

const db = vi.hoisted(() => ({
  pool: { query: vi.fn(), connect: vi.fn() },
}));
vi.mock("../db.js", () => db);

vi.mock("../lib/cognitiveAssessmentReadiness.js", () => ({
  loadCognitiveAssessmentReadiness: vi.fn(async () => ({
    taskDefinitions: { ready: true },
    languages: [{ language: "en", ready: true }],
  })),
  cognitiveReadinessBlockersForLanguage: vi.fn(() => []),
}));
vi.mock("../services/cognitiveAssessmentReminders.js", () => ({
  markCognitiveAssessmentReminderCompleted: vi.fn(async () => undefined),
}));

import router from "./cognitiveAssessment.js";

const MEMBER = "dev-synthetic-voice-practice-v1";
const SAVED = "11111111-2222-4333-8444-555555555555";
const LATER = "99999999-8888-4777-8666-555555555555";
const SAVED_AT = new Date("2026-06-01T09:18:00.000Z");
const LATER_AT = new Date("2026-08-01T10:12:00.000Z");
/** What `now()` really writes: microseconds a JavaScript Date cannot hold. */
const MICROSECOND_AT = new Date("2026-06-01T09:18:00.123Z");

function app() {
  const server = express();
  server.use(express.json());
  server.use((req, _res, next) => {
    (req as express.Request & { user?: { id: string } }).user = { id: MEMBER };
    next();
  });
  server.use("/api/cognitive-assessment", router);
  return server;
}

const sessionRow = (id: string, completedAt: Date) => ({
  id,
  started_at: completedAt,
  completed_at: completedAt,
  input_mode: "wizard",
  language: "en",
  response_count: "12",
});

/** Which statement is which, by the table and shape the route asks for. */
const isCutQuery = (sql: string) => /from public\.cc_sessions s/.test(sql) && /and s\.id = \$2/.test(sql)
  && !/count\(r\.id\)/.test(sql);
const isWindowQuery = (sql: string) => /from public\.cc_sessions s/.test(sql) && /count\(r\.id\)/.test(sql)
  && /limit \$2/.test(sql);
const isResponsesQuery = (sql: string) => /from public\.cc_task_responses r/.test(sql);

const flat = (sql: unknown) => String(sql).replace(/\s+/g, " ").trim();

function callMatching(match: (sql: string) => boolean) {
  const call = db.pool.query.mock.calls.find(([sql]) => match(flat(sql)));
  return call ? { sql: flat(call[0]), params: (call[1] ?? []) as unknown[] } : null;
}

/** Answers each statement the route sends by what it asked for. */
function respond(options: { cut?: unknown; window?: unknown[] } = {}) {
  db.pool.query.mockImplementation(async (sql: unknown) => {
    const text = flat(sql);
    if (isCutQuery(text)) return { rows: options.cut ? [options.cut] : [] };
    if (isWindowQuery(text)) return { rows: options.window ?? [] };
    if (isResponsesQuery(text)) return { rows: [] };
    return { rows: [] };
  });
}

beforeEach(() => {
  db.pool.query.mockReset();
});

describe("GET /history?asOf", () => {
  it("cuts the window at the named check and says so", async () => {
    // The regression. Without the cut, the window query carried no upper bound
    // and the payload described the member's latest state, whichever report
    // was on screen.
    respond({
      cut: { id: SAVED, completed_at: SAVED_AT },
      window: [sessionRow(SAVED, SAVED_AT)],
    });

    const response = await request(app())
      .get(`/api/cognitive-assessment/history?asOf=${SAVED}`)
      .expect(200);

    const window = callMatching(isWindowQuery);
    expect(window, "the route never asked for the session window").not.toBeNull();
    expect(window!.sql, "the window query has no upper bound, so it still means 'now'")
      .toMatch(/\(s\.completed_at, s\.id\) <= \(\s*select c\.completed_at, c\.id from public\.cc_sessions c where c\.id = \$3::uuid\s*\)/);
    // Row-wise and not `completed_at <=` alone: two checks can share a
    // timestamp, so the timestamp by itself is not a total order and would
    // either drop the cut row's twin or admit it.
    expect(window!.params).toEqual([MEMBER, 24, SAVED]);
    expect(response.body.asOfSessionId).toBe(SAVED);
  });

  it("never carries the cut timestamp through Node", async () => {
    // Codex P1 on #1348, confirmed against Postgres. `now()` writes
    // microseconds; the `pg` default parser returns a JavaScript `Date`, which
    // holds milliseconds. So a `completed_at` read out of Node comes back
    // truncated — `.123456` as `.123000` — and as a `<=` bound that truncated
    // value is LESS than the row it came from. The cut check was therefore
    // excluded from its own window, and the payload silently described the
    // PREVIOUS check while `asOfSessionId` still named the right one.
    //
    // Proven against Development Postgres with a `.123456` row: the truncated
    // bound returned 1 of 2 rows with the cut row absent; the SQL-resolved cut
    // returned both with the cut row present.
    //
    // So the guard is structural: no Date and no timestamp string may appear in
    // the window query's parameters at all. Reading the cut's own timestamp in
    // SQL is the only form that cannot be truncated on the way.
    respond({ cut: { id: SAVED, completed_at: MICROSECOND_AT }, window: [sessionRow(SAVED, MICROSECOND_AT)] });

    await request(app()).get(`/api/cognitive-assessment/history?asOf=${SAVED}`).expect(200);

    const window = callMatching(isWindowQuery);
    for (const param of window!.params) {
      expect(param instanceof Date, `a Date reached the window query as a bound: ${String(param)}`).toBe(false);
      expect(
        typeof param === "string" && /\d{4}-\d{2}-\d{2}T/.test(param),
        `a timestamp string reached the window query as a bound: ${String(param)}`,
      ).toBe(false);
    }
    // And the cut query must not RETURN the timestamp either, so nothing
    // downstream can be tempted to pass it. Filtering on it in the where
    // clause is fine and necessary — only the select list matters.
    const cut = callMatching(isCutQuery);
    const selectList = cut!.sql.slice(0, cut!.sql.indexOf(" from "));
    expect(selectList, "the cut query returns completed_at, which is what gets truncated")
      .not.toMatch(/completed_at/);
  });

  it("resolves the cut from the member's own completed checks", async () => {
    respond({ cut: { id: SAVED, completed_at: SAVED_AT }, window: [sessionRow(SAVED, SAVED_AT)] });

    await request(app()).get(`/api/cognitive-assessment/history?asOf=${SAVED}`).expect(200);

    const cut = callMatching(isCutQuery);
    expect(cut, "the route did not resolve the cut").not.toBeNull();
    expect(cut!.params).toEqual([MEMBER, SAVED]);
    // Another member's session id, or an abandoned or unfinished one, must not
    // become a cut: it would silently widen the window back to everything.
    expect(cut!.sql).toMatch(/s\.user_id = \$1/);
    expect(cut!.sql).toMatch(/s\.completed_at is not null/);
    expect(cut!.sql).toMatch(/s\.abandoned = false/);
  });

  it("means now when no check is named", async () => {
    respond({ window: [sessionRow(LATER, LATER_AT), sessionRow(SAVED, SAVED_AT)] });

    const response = await request(app()).get("/api/cognitive-assessment/history").expect(200);

    expect(callMatching(isCutQuery), "nothing was asked for, so nothing should be resolved").toBeNull();
    const window = callMatching(isWindowQuery);
    expect(window!.sql).not.toMatch(/<= \(\$3/);
    expect(window!.params).toEqual([MEMBER, 24]);
    expect(response.body.asOfSessionId).toBeNull();
    expect(response.body.history).toHaveLength(2);
  });

  it("refuses an asOf that names no completed check of this member's", async () => {
    // Falling back to the latest window here would be the original bug wearing
    // a parameter: the caller asked for a cut and would be handed uncut data
    // with nothing to tell it apart.
    respond({ cut: undefined, window: [sessionRow(LATER, LATER_AT)] });

    const response = await request(app())
      .get(`/api/cognitive-assessment/history?asOf=${LATER}`)
      .expect(200);

    expect(callMatching(isWindowQuery), "the window was loaded anyway").toBeNull();
    expect(response.body.asOfSessionId).toBeNull();
    expect(response.body.history).toEqual([]);
    expect(response.body.baselineBands).toEqual([]);
  });

  it("refuses a malformed asOf without touching the database", async () => {
    respond({ window: [sessionRow(LATER, LATER_AT)] });

    const response = await request(app())
      .get("/api/cognitive-assessment/history?asOf=not-a-session")
      .expect(200);

    expect(db.pool.query).not.toHaveBeenCalled();
    expect(response.body.asOfSessionId).toBeNull();
    expect(response.body.history).toEqual([]);
  });
});
