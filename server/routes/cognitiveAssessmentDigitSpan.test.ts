import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StoredDigitSpanTrial } from "../lib/cognitiveAssessmentDigitSpan.js";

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

const MEMBER = "dev-synthetic-cc-stage0b";
const SESSION = "11111111-2222-4333-8444-555555555555";
const PIN = "aaaaaaaa-1111-4111-8111-111111111111";
const CONTENT = {
  forward_prompt: "Repeat the numbers in the same order.",
  backward_prompt: "Repeat the numbers in reverse order.",
  forward_trials: [{ length: 3, sequences: ["4-8-2", "6-1-9"] }],
  backward_trials: [{ length: 2, sequences: ["2-4", "5-8"] }],
};

type Trial = StoredDigitSpanTrial & { user_id: string; session_id: string };
let trials: Trial[] = [];
let savedResponse: Record<string, unknown> | null = null;

const flat = (sql: unknown) => String(sql).replace(/\s+/g, " ").trim();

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

async function handle(sql: unknown, params: unknown[] = []) {
  const text = flat(sql);
  if (["begin", "commit", "rollback"].includes(text.toLowerCase())) return { rows: [] };
  if (/from public\.cc_sessions/.test(text) && /for update/.test(text)) {
    return { rows: [{ id: SESSION, started_at: new Date(), completed_at: null, input_mode: "wizard", language: "en" }] };
  }
  if (/update public\.cc_sessions/.test(text)) return { rows: [] };
  if (/select id::text, content from public\.cc_session_served_content/.test(text)) {
    return { rows: [{ id: PIN, content: CONTENT }] };
  }
  if (/select item_bank_ids::text\[\], rotation_form_id::text/.test(text)) {
    return { rows: [{ item_bank_ids: [], rotation_form_id: null }] };
  }
  if (/from public\.cc_session_digit_trials/.test(text)) {
    return { rows: trials.map(({ user_id: _userId, session_id: _sessionId, ...trial }) => ({ ...trial })) };
  }
  if (/insert into public\.cc_session_digit_trials/.test(text)) {
    const [userId, sessionId, _pinId, direction, length, attempt, ordinal, sequenceIndex] = params;
    const exists = trials.some((trial) => trial.session_id === sessionId
      && trial.direction === direction && trial.length === length && trial.attempt === attempt);
    if (!exists) {
      trials.push({
        id: `00000000-0000-4000-8000-${String(ordinal).padStart(12, "0")}`,
        user_id: String(userId),
        session_id: String(sessionId),
        direction: String(direction),
        length: Number(length),
        attempt: Number(attempt),
        ordinal: Number(ordinal),
        sequence_index: Number(sequenceIndex),
        correct: null,
      });
    }
    return { rows: [] };
  }
  if (/update public\.cc_session_digit_trials/.test(text)) {
    const [trialId, sessionId, userId, correct] = params;
    const trial = trials.find((candidate) => candidate.id === trialId
      && candidate.session_id === sessionId && candidate.user_id === userId && candidate.correct === null);
    if (!trial) return { rows: [] };
    trial.correct = Boolean(correct);
    return { rows: [{ correct: trial.correct }] };
  }
  if (/from public\.cc_task_definitions/.test(text)) {
    return { rows: [{ id: "digit_span", scoring_config: { forward_max_length: 3, backward_max_length: 2 } }] };
  }
  if (/delete from public\.cc_task_responses/.test(text)) return { rows: [] };
  if (/insert into public\.cc_task_responses/.test(text)) {
    savedResponse = JSON.parse(String(params.at(-1)));
    return { rows: [] };
  }
  if (/select distinct task_definition_id from public\.cc_task_responses/.test(text)) {
    return { rows: savedResponse ? [{ task_definition_id: "digit_span" }] : [] };
  }
  return { rows: [] };
}

beforeEach(() => {
  trials = [];
  savedResponse = null;
  db.pool.query.mockReset();
  db.pool.connect.mockReset();
  db.pool.query.mockImplementation((sql: unknown, params?: unknown[]) => handle(sql, params));
  db.pool.connect.mockImplementation(async () => ({
    query: (sql: unknown, params?: unknown[]) => db.pool.query(sql, params),
    release: () => undefined,
  }));
});

function current() {
  return request(app()).post(`/api/cognitive-assessment/sessions/${SESSION}/digit-span/current`).send({});
}

function answer(trialId: string, value: string) {
  return request(app()).post(`/api/cognitive-assessment/sessions/${SESSION}/digit-span/answer`)
    .send({ trialId, answer: value });
}

describe("digit-span stepwise routes", () => {
  it("issues one trial and replays it idempotently", async () => {
    const first = await current().expect(200);
    const replay = await current().expect(200);

    expect(first.body.trial).toMatchObject({ direction: "forward", length: 3, sequence: "4-8-2" });
    expect(replay.body.trial).toEqual(first.body.trial);
    expect(trials).toHaveLength(1);
  });

  it("lets concurrent current calls converge on one issued row", async () => {
    const [left, right] = await Promise.all([current(), current()]);
    expect(left.status).toBe(200);
    expect(right.status).toBe(200);
    expect(left.body.trial.id).toBe(right.body.trial.id);
    expect(trials).toHaveLength(1);
  });

  it("scores immediately without writing the raw answer to any database call", async () => {
    const issued = await current().expect(200);
    const response = await answer(issued.body.trial.id, "482").expect(200);

    expect(response.body).toMatchObject({ accepted: true, alreadyAnswered: false, correct: true });
    const databaseParams = db.pool.query.mock.calls.flatMap((call) => (call[1] ?? []) as unknown[]);
    expect(databaseParams).not.toContain("482");
    expect(trials[0]?.correct).toBe(true);
  });

  it("uses the second same-length sequence after a failure and switches direction after two", async () => {
    const first = await current().expect(200);
    await answer(first.body.trial.id, "").expect(200);
    const retry = await current().expect(200);
    expect(retry.body.trial).toMatchObject({ direction: "forward", length: 3, sequence: "6-1-9" });

    await answer(retry.body.trial.id, "").expect(200);
    const backward = await current().expect(200);
    expect(backward.body.trial).toMatchObject({ direction: "backward", length: 2, sequence: "2-4" });
  });

  it("treats a repeated answer as already consumed without changing its verdict", async () => {
    const issued = await current().expect(200);
    await answer(issued.body.trial.id, "482").expect(200);
    const repeated = await answer(issued.body.trial.id, "000").expect(200);

    expect(repeated.body).toMatchObject({ accepted: false, alreadyAnswered: true, correct: true });
    expect(trials[0]?.correct).toBe(true);
  });

  it("does not let a client skip to an invented trial", async () => {
    await current().expect(200);
    await answer("ffffffff-ffff-4fff-8fff-ffffffffffff", "482").expect(404);
    expect(trials).toHaveLength(1);
    expect(trials[0]?.correct).toBeNull();
  });

  it("refuses final save before the ladder is complete", async () => {
    await current().expect(200);
    await request(app()).post(`/api/cognitive-assessment/sessions/${SESSION}/responses`)
      .send({ taskDefinitionId: "digit_span", responseData: {} })
      .expect(409);
    expect(savedResponse).toBeNull();
  });

  it("saves only the server-derived summary after both directions finish", async () => {
    const forward = await current().expect(200);
    await answer(forward.body.trial.id, "482").expect(200);
    const backward = await current().expect(200);
    const finished = await answer(backward.body.trial.id, "42").expect(200);
    expect(finished.body.complete).toBe(true);

    await request(app()).post(`/api/cognitive-assessment/sessions/${SESSION}/responses`)
      .send({
        taskDefinitionId: "digit_span",
        responseData: { score: 999, trials: [{ sequence: "leak", answer: "leak" }] },
      })
      .expect(200);

    expect(savedResponse).toMatchObject({
      score: 5,
      max_score: 5,
      longest_span_forward: 3,
      longest_span_backward: 2,
      answered_trial_count: 2,
      scoring_method: "digit_span_stepwise_v2",
    });
    expect(savedResponse).not.toHaveProperty("trials");
    expect(JSON.stringify(savedResponse)).not.toContain("leak");
    expect(JSON.stringify(savedResponse)).not.toContain("4-8-2");
  });
});
