import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Covers the abandonment write path and, above all, the resume it has to
 * coordinate with.
 *
 * The regression this file exists for: `abandoned` is detected from the page
 * hiding, which a reload also does, and the runner restores its session id
 * from `sessionStorage`, which survives a reload. If loading a session did not
 * clear the flag, a member who reloaded mid-check-in would answer every
 * remaining task and then be refused at `/complete`, which filters on
 * `abandoned = false`.
 *
 * The pool is mocked rather than hit, so these assert the statements the route
 * issues and the order it issues them in. The SQL semantics themselves are
 * verified against the database separately.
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
const SESSION = "11111111-2222-4333-8444-555555555555";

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

/** Every statement the route sent, whitespace collapsed. */
function statements(): string[] {
  return db.pool.query.mock.calls.map(([sql]) => String(sql).replace(/\s+/g, " ").trim());
}

function paramsOf(match: RegExp): unknown[] | null {
  const call = db.pool.query.mock.calls.find(([sql]) => match.test(String(sql).replace(/\s+/g, " ")));
  return call ? (call[1] as unknown[]) : null;
}

beforeEach(() => {
  db.pool.query.mockReset();
  db.pool.connect.mockReset();
});

describe("POST /sessions/:sessionId/abandon", () => {
  it("records the task the member was on", async () => {
    db.pool.query.mockResolvedValue({ rows: [{ id: SESSION, abandon_task_id: "digit_span" }] });

    const response = await request(app())
      .post(`/api/cognitive-assessment/sessions/${SESSION}/abandon`)
      .send({ taskDefinitionId: "digit_span" });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ sessionId: SESSION, abandonTaskId: "digit_span" });

    const sql = statements()[0];
    expect(sql).toContain("update public.cc_sessions");
    expect(sql).toContain("set abandoned = true");
    // keeps the first task reported, because both exit signals can fire once
    expect(sql).toContain("coalesce( abandon_task_id");
    // and can never undo a completion
    expect(sql).toContain("completed_at is null");
    expect(paramsOf(/set abandoned = true/)).toEqual([SESSION, MEMBER, "digit_span"]);
  });

  it("accepts an abandonment with no task", async () => {
    db.pool.query.mockResolvedValue({ rows: [{ id: SESSION, abandon_task_id: null }] });
    const response = await request(app())
      .post(`/api/cognitive-assessment/sessions/${SESSION}/abandon`)
      .send({});
    expect(response.status).toBe(200);
    expect(response.body.abandonTaskId).toBeNull();
    expect(paramsOf(/set abandoned = true/)).toEqual([SESSION, MEMBER, null]);
  });

  it("is a 404 when the row does not match, which includes an already completed session", async () => {
    db.pool.query.mockResolvedValue({ rows: [] });
    const response = await request(app())
      .post(`/api/cognitive-assessment/sessions/${SESSION}/abandon`)
      .send({ taskDefinitionId: "digit_span" });
    expect(response.status).toBe(404);
  });

  it("rejects a session id that is not a uuid without touching the database", async () => {
    const response = await request(app())
      .post("/api/cognitive-assessment/sessions/not-a-uuid/abandon")
      .send({});
    expect(response.status).toBe(400);
    expect(db.pool.query).not.toHaveBeenCalled();
  });
});

describe("GET /sessions/:sessionId clears an abandonment", () => {
  it("reactivates before reading, so a resumed session can still be completed", async () => {
    db.pool.query.mockImplementation(async (sql: string) => {
      const text = String(sql).replace(/\s+/g, " ");
      if (/set abandoned = false/.test(text)) return { rows: [{ id: SESSION }] };
      if (/from public\.cc_sessions/.test(text)) {
        return { rows: [{ id: SESSION, started_at: new Date(), completed_at: null, input_mode: "wizard", language: "en" }] };
      }
      return { rows: [] };
    });

    const response = await request(app()).get(`/api/cognitive-assessment/sessions/${SESSION}`);
    expect(response.status).toBe(200);

    const sent = statements();
    const reactivate = sent.findIndex((sql) => /set abandoned = false/.test(sql));
    const read = sent.findIndex((sql) => /select id::text, started_at/.test(sql));

    expect(reactivate).toBeGreaterThanOrEqual(0);
    expect(read).toBeGreaterThanOrEqual(0);
    // Order is the point: the runner must never be handed a session that
    // `/complete` would refuse.
    expect(reactivate).toBeLessThan(read);

    const sql = sent[reactivate];
    expect(sql).toContain("abandon_task_id = null");
    expect(sql).toContain("completed_at is null");
    expect(paramsOf(/set abandoned = false/)).toEqual([SESSION, MEMBER]);
  });
});
