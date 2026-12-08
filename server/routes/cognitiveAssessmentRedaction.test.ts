import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { findScorerOwnedKeys } from "../../shared/cognitiveAssessmentRedaction.js";

/**
 * The runner must not hand the member the answer.
 *
 * THE BUG. Every scoring key in the instrument reached the browser. Not drawn
 * on screen, but present in the JSON the page fetches, so devtools or a proxy
 * reads it:
 *
 *   - story recall shipped `idea_units`, and `story_recall_delayed` shipped
 *     them EXPLICITLY on the page asking the member to recall the story
 *     without looking back;
 *   - `similarities` shipped `scoring_rubric` and both answer-example lists
 *     for all four served items;
 *   - `fluency_semantic` shipped `acceptable_responses_reference`;
 *   - `clock_drawing` shipped all four `target_times` next to the chosen one.
 *
 * THE FIX, and the thing these tests are really guarding. Redaction happens at
 * the RESPONSE BOUNDARY ONLY. `cc_session_served_content` pins the task as
 * served and `scoreWithServedContent` scores from that pin, so the pin must
 * keep the full content. Redact before the pin is written and the server
 * deletes the key it needs to score with — every response would then be scored
 * against nothing. The pin assertion below is therefore not a nicety; it is
 * the test that stops the fix from breaking scoring.
 *
 * The pool is mocked, so these assert what the route issues and returns. Note
 * that `server/**` is 232-of-235 dark to CI — the load-bearing recursive
 * contract lives in `shared/cognitiveAssessmentRedaction.test.ts`, which CI
 * does run. These add the route-level coverage on top.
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
const STORY_ITEM = "aaaaaaaa-1111-4111-8111-111111111111";
const SIM_ITEM = "bbbbbbbb-2222-4222-8222-222222222222";
const SEM_ITEM = "cccccccc-3333-4333-8333-333333333333";
const PHON_ITEM = "dddddddd-4444-4444-8444-444444444444";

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

// Shapes as the database holds them; values invented throughout.
const STORY = {
  title: "Invented Title",
  body: "An invented sentence.",
  word_count: 4,
  idea_units: ["unit_one", "unit_two"],
};
const SIMILARITY = {
  pair: ["inventa", "inventb"],
  scoring_rubric: "invented rubric",
  abstract_answer_examples: ["invented abstract"],
  concrete_answer_examples: ["invented concrete"],
};
const SEMANTIC = { category: "invented category", acceptable_responses_reference: ["a", "b"] };
const CLOCK_STATIC = {
  target_times: ["0:00", "1:11", "2:22", "3:33"],
  languages: { en: { wizard_prompt: "Set the clock to {time}." } },
};
const DIGIT_STATIC = {
  forward_trials: [{ length: 3, sequences: ["0-0-0", "1-1-1"] }],
  backward_trials: [{ length: 2, sequences: ["2-2", "3-3"] }],
  languages: { en: { forward_prompt: "Repeat them." } },
};

const DEFINITIONS = [
  { id: "story_recall_immediate", display_order: 1, domain: "episodic_memory", task_type: "recall",
    content_source: "item_bank", expected_duration_sec: 90, content_static: null, scoring_config: {} },
  { id: "story_recall_delayed", display_order: 2, domain: "episodic_memory", task_type: "recall",
    content_source: "item_bank", expected_duration_sec: 60, content_static: null, scoring_config: {} },
  { id: "similarities", display_order: 3, domain: "abstract_reasoning", task_type: "verbal",
    content_source: "item_bank", expected_duration_sec: 120, content_static: null, scoring_config: {} },
  { id: "fluency_semantic", display_order: 4, domain: "language", task_type: "verbal",
    content_source: "item_bank", expected_duration_sec: 60, content_static: null,
    scoring_config: { category_examples: ["server only"] } },
  { id: "fluency_phonemic", display_order: 5, domain: "language", task_type: "verbal",
    content_source: "item_bank", expected_duration_sec: 60, content_static: null,
    scoring_config: { letter_examples_en: ["server only"] } },
  { id: "clock_drawing", display_order: 6, domain: "visuospatial", task_type: "drawing",
    content_source: "static", expected_duration_sec: 90, content_static: CLOCK_STATIC,
    scoring_config: { target_time_options: CLOCK_STATIC.target_times } },
  { id: "digit_span", display_order: 7, domain: "attention", task_type: "span",
    content_source: "static", expected_duration_sec: 90, content_static: DIGIT_STATIC, scoring_config: {} },
];

const ITEM_BANK = [
  { id: STORY_ITEM, task_definition_id: "story_recall_immediate", content: STORY, difficulty_tier: 1, language: "en" },
  { id: SIM_ITEM, task_definition_id: "similarities", content: SIMILARITY, difficulty_tier: 1, language: "en" },
  { id: SEM_ITEM, task_definition_id: "fluency_semantic", content: SEMANTIC, difficulty_tier: 1, language: "en" },
  { id: PHON_ITEM, task_definition_id: "fluency_phonemic", content: { letter: "X" }, difficulty_tier: 1, language: "en" },
];

const SESSION_ROW = {
  id: SESSION, started_at: new Date("2026-06-01T09:00:00Z"), completed_at: null,
  input_mode: "wizard", language: "en",
};

const flat = (sql: unknown) => String(sql).replace(/\s+/g, " ").trim();
const isPinWrite = (s: string) => /insert into public\.cc_session_served_content/.test(s);

function respond() {
  const handle = async (sql: unknown) => {
    const text = flat(sql);
    if (/from public\.cc_task_definitions/.test(text)) return { rows: DEFINITIONS };
    if (isPinWrite(text)) return { rows: [] };
    if (/from public\.cc_session_served_content/.test(text)) return { rows: [] };
    if (/from public\.cc_item_bank/.test(text)) return { rows: ITEM_BANK };
    if (/from public\.cc_rotation_forms/.test(text)) return { rows: [] };
    if (/from public\.cc_sessions/.test(text) || /insert into public\.cc_sessions/.test(text)) {
      return { rows: [SESSION_ROW] };
    }
    if (/from public\.profiles/.test(text)) {
      return { rows: [{ country_code: "ES", city: null, region: null, timezone: "Europe/Madrid" }] };
    }
    return { rows: [] };
  };
  db.pool.query.mockImplementation(handle);
  db.pool.connect.mockImplementation(async () => ({
    query: (sql: unknown, params?: unknown) => { db.pool.query(sql, params); return handle(sql); },
    release: () => undefined,
  }));
}

async function runnerTasks() {
  const response = await request(app())
    .get(`/api/cognitive-assessment/sessions/${SESSION}`)
    .expect(200);
  // The runner payload is nested under `session`, not at the top level.
  const tasks = response.body?.session?.tasks ?? [];
  expect(tasks.length, "the runner should have returned tasks").toBeGreaterThan(0);
  return tasks as Array<{ id: string; content: Record<string, unknown> }>;
}
const task = (tasks: Awaited<ReturnType<typeof runnerTasks>>, id: string) =>
  tasks.find((entry) => entry.id === id)?.content ?? {};

beforeEach(() => {
  db.pool.query.mockReset();
  db.pool.connect.mockReset();
  respond();
});

describe("the runner payload carries no scoring key", () => {
  it("rejects every scorer-owned key across the whole payload", () => {
    // The assertion that matters. Recursive, so it also covers the similarities
    // rubric nested inside items[], which a top-level strip would miss.
    return runnerTasks().then((tasks) => {
      expect(findScorerOwnedKeys(tasks)).toEqual([]);
    });
  });

  it("story recall immediate: story yes, idea units no", async () => {
    const content = task(await runnerTasks(), "story_recall_immediate");
    expect(content.title).toBe("Invented Title");
    expect(content.body).toBe("An invented sentence.");
    expect(content).not.toHaveProperty("idea_units");
  });

  it("story recall delayed: prompt yes, idea units no", async () => {
    // The route built this one by explicitly copying idea_units across.
    const content = task(await runnerTasks(), "story_recall_delayed");
    expect(content.delayed).toBe(true);
    expect(content).toHaveProperty("prompt");
    expect(content).not.toHaveProperty("idea_units");
  });

  it("similarities: the pair yes, rubric and answer examples no", async () => {
    const content = task(await runnerTasks(), "similarities");
    const items = content.items as Array<{ content: Record<string, unknown> }>;
    expect(items.length).toBeGreaterThan(0);
    for (const item of items) {
      expect(item.content.pair).toEqual(["inventa", "inventb"]);
      expect(item.content).not.toHaveProperty("scoring_rubric");
      expect(item.content).not.toHaveProperty("abstract_answer_examples");
      expect(item.content).not.toHaveProperty("concrete_answer_examples");
    }
  });

  it("semantic fluency: the category yes, the validity list no", async () => {
    const content = task(await runnerTasks(), "fluency_semantic");
    expect(content.category).toBe("invented category");
    expect(content).not.toHaveProperty("acceptable_responses_reference");
  });

  it("phonemic fluency: the letter yes, and scoring_config never leaves the server", async () => {
    const tasks = await runnerTasks();
    expect(task(tasks, "fluency_phonemic").letter).toBe("X");
    // letter_examples_* / category_examples live in scoring_config, which
    // `runnerTaskBase` omits. Assert it stayed omitted rather than assume it.
    expect(JSON.stringify(tasks)).not.toContain("server only");
    expect(JSON.stringify(tasks)).not.toContain("scoringConfig");
  });

  it("clock drawing: the selected target yes, all four options no", async () => {
    const content = task(await runnerTasks(), "clock_drawing");
    expect(typeof content.target_time).toBe("string");
    expect(CLOCK_STATIC.target_times).toContain(content.target_time);
    expect(content).not.toHaveProperty("target_times");
    expect(content).not.toHaveProperty("target_time_options");
    // The prompt the client renders must survive the redaction.
    // `localizedStaticContent` resolves `languages` into the content and drops
    // the key, so assert on the resolved prompt rather than on `languages`.
    expect(content.wizard_prompt).toBe("Set the clock to {time}.");
  });
});

describe("the pin keeps what the client loses", () => {
  it("writes the FULL content to cc_session_served_content", async () => {
    // Redaction is at the response boundary only. If it ever moves before the
    // pin, scoring loses its key and every response is scored against nothing.
    // This is the test that catches that.
    await runnerTasks();
    const write = db.pool.query.mock.calls.find(([sql]) => isPinWrite(flat(sql)));
    expect(write, "the session should have been pinned").toBeTruthy();

    const params = (write?.[1] ?? []) as unknown[];
    const pinned = params.filter((value): value is string => typeof value === "string" && value.startsWith("{"));
    const blob = pinned.join(" ");

    expect(blob).toContain("idea_units");
    expect(blob).toContain("scoring_rubric");
    expect(blob).toContain("abstract_answer_examples");
    expect(blob).toContain("acceptable_responses_reference");
    expect(blob).toContain("target_times");
  });
});

describe("digit span — tripwire, not coverage", () => {
  it("still sends the trial sequences until Stage 0b lands", async () => {
    // Deliberate. Digit span is an adaptive ladder: a correct answer moves to
    // the next longer length, a wrong one retries the same length using the
    // SECOND sequence, so both per length are in use and a stable per-session
    // pick would change the measurement. Bounding it to one trial needs
    // stepwise serving, which is a protocol change.
    //
    // When that lands, this test fails and forces the lists, these tests and
    // the docs to move together.
    const content = task(await runnerTasks(), "digit_span");
    expect(content).toHaveProperty("forward_trials");
    expect(content).toHaveProperty("backward_trials");
  });
});
