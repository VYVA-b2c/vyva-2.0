import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A check-in scores against the content it actually served.
 *
 * THE BUG, as it stood before migration 0128.
 *
 * `scoreWithServedContent` re-derived the served item: `buildServedTask` ->
 * `buildRunnerTask` re-ran `stablePick` against the item pool AS IT STANDS AT
 * SCORE TIME. The served `item_bank_id` was already on the response row and
 * was used only to *flag* a disagreement, never to score from. So:
 *
 *   - a pool that changed between serve and score shifted `stablePick`'s
 *     modulo, and the answer was scored against an item the member never saw;
 *   - pinning by id alone would not have fixed it, because an item's `content`
 *     can be edited in place — the content pipeline exists so AI-written items
 *     get reviewed and corrected, so an id stops meaning a fixed prompt;
 *   - `similarities` serves FOUR items via `itemBankIds` and sets
 *     `itemBankId` null, while `cc_task_responses` has one `item_bank_id`
 *     column — so its four prompts were recorded NOWHERE, and the mismatch
 *     check was vacuous for it (both sides null, so it short-circuits).
 *
 * And selection cannot become exposure-aware until this is closed: once
 * `stablePick` depends on what a member has seen, re-derivation is guaranteed
 * to diverge, because history at score time is not history at serve time.
 *
 * The pool is mocked, so these assert the statements the route issues. The
 * write-once semantics were verified against Development Postgres: a second
 * pin for the same task is dropped and the first serve stands.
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
const SERVED_ITEM = "aaaaaaaa-1111-4111-8111-111111111111";
const OTHER_ITEM = "bbbbbbbb-2222-4222-8222-222222222222";
const SERVED_FORM = "cccccccc-3333-4333-8333-333333333333";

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

const DEFINITIONS = [
  {
    id: "story_recall_immediate", display_order: 2, domain: "episodic_memory", task_type: "recall",
    content_source: "item_bank", expected_duration_sec: 90, content_static: null,
    scoring_config: { method: "narrative_recall_idea_units" },
  },
  {
    id: "similarities", display_order: 6, domain: "abstract_reasoning", task_type: "verbal",
    content_source: "item_bank", expected_duration_sec: 120, content_static: null,
    scoring_config: { method: "similarities" },
  },
  // A rotation-source task, so the pin exemption is covered for forms too and
  // not only for item-bank ids.
  {
    id: "orientation", display_order: 1, domain: "awareness", task_type: "structured",
    content_source: "rotation", expected_duration_sec: 60, content_static: null,
    scoring_config: { method: "orientation" },
  },
];

const SESSION_ROW = {
  id: SESSION, started_at: new Date("2026-06-01T09:00:00Z"), completed_at: null,
  input_mode: "wizard", language: "en",
};

/** The story the member was actually shown, and the one the pool would hand back now. */
const PINNED_STORY = { title: "The pinned story", idea_units: ["pinned one", "pinned two"] };
// Five units against the pinned two, so the scorer's own `total_idea_units`
// says which story it was handed, without depending on how it matches words.
const CURRENT_POOL_STORY = {
  title: "A DIFFERENT story",
  idea_units: ["pool one", "pool two", "pool three", "pool four", "pool five"],
};

const flat = (sql: unknown) => String(sql).replace(/\s+/g, " ").trim();
const isDefinitions = (s: string) => /from public\.cc_task_definitions/.test(s);
const isItemBank = (s: string) => /from public\.cc_item_bank/.test(s);
const isRotation = (s: string) => /from public\.cc_rotation_forms/.test(s);
const isPinRead = (s: string) => /from public\.cc_session_served_content/.test(s);
const isPinWrite = (s: string) => /insert into public\.cc_session_served_content/.test(s);

function callsMatching(match: (sql: string) => boolean) {
  return db.pool.query.mock.calls
    .filter(([sql]) => match(flat(sql)))
    .map((call) => ({ sql: flat(call[0]), params: (call[1] ?? []) as unknown[] }));
}
const callMatching = (match: (sql: string) => boolean) => callsMatching(match)[0] ?? null;

/**
 * Answers each statement by what it asked for. `pins` is the pin table's
 * contents; pass [] for a session that was never pinned.
 */
function respond(options: { pins?: unknown[]; itemBank?: unknown[] } = {}) {
  const handle = async (sql: unknown) => {
    const text = flat(sql);
    if (isDefinitions(text)) return { rows: DEFINITIONS };
    if (isPinWrite(text)) return { rows: [] };
    if (isPinRead(text)) return { rows: options.pins ?? [] };
    if (isItemBank(text)) {
      return {
        rows: options.itemBank ?? [
          { id: SERVED_ITEM, task_definition_id: "story_recall_immediate", content: CURRENT_POOL_STORY, difficulty_tier: 1, language: "en" },
          { id: OTHER_ITEM, task_definition_id: "similarities", content: { pair: ["apple", "orange"] }, difficulty_tier: 1, language: "en" },
        ],
      };
    }
    if (isRotation(text)) return { rows: [] };
    // Both the create insert and every session read hand back the same row.
    if (/from public\.cc_sessions/.test(text) || /insert into public\.cc_sessions/.test(text)) {
      return { rows: [SESSION_ROW] };
    }
    if (/from public\.profiles/.test(text)) {
      return { rows: [{ country_code: "ES", city: null, region: null, timezone: "Europe/Madrid" }] };
    }
    return { rows: [] };
  };
  db.pool.query.mockImplementation(handle);
  // `/responses` runs in a transaction, so its statements go through a client
  // rather than the pool. Same dispatcher, and the calls land in the same list.
  db.pool.connect.mockImplementation(async () => ({
    query: (sql: unknown, params?: unknown) => {
      db.pool.query(sql, params);
      return handle(sql);
    },
    release: () => undefined,
  }));
}

const pinRow = (taskId: string, content: unknown, extra: Record<string, unknown> = {}) => ({
  task_definition_id: taskId,
  language: "en",
  item_bank_id: null,
  item_bank_ids: [],
  rotation_form_id: null,
  content,
  ...extra,
});

beforeEach(() => {
  db.pool.query.mockReset();
});

describe("served content is pinned, and scoring reads the pin", () => {
  it("scores the answer against the pinned story, not the pool's current one", async () => {
    // The regression. The pool now hands back a DIFFERENT story for this task;
    // re-deriving would score the member's answer against that one.
    respond({
      pins: [pinRow("story_recall_immediate", PINNED_STORY, { item_bank_id: SERVED_ITEM, item_bank_ids: [SERVED_ITEM] })],
    });

    await request(app())
      .post(`/api/cognitive-assessment/sessions/${SESSION}/responses`)
      .send({
        taskDefinitionId: "story_recall_immediate",
        responseData: { recall_text: "pinned one and pinned two" },
        itemBankId: SERVED_ITEM,
      });

    // The scorer must have read the pin table. If it re-derived, it would have
    // had to go to the item bank for this task's content instead.
    expect(callMatching(isPinRead), "the scorer never read the pin").not.toBeNull();
    const written = db.pool.query.mock.calls.find(([sql]) => /insert into public\.cc_task_responses/.test(flat(sql)));
    expect(written, "the response was never saved").toBeTruthy();
    const saved = JSON.parse(String((written![1] as unknown[]).at(-1)));
    // The pinned story has two idea units; the pool's current one has five. The
    // scorer records how many it was given, so this says which content reached
    // it — the point of the fix — without asserting anything about matching.
    expect(saved.total_idea_units, "the scorer was handed the pool's story, not the pinned one").toBe(2);
    expect(saved.scoring_flags).not.toContain("served_content_missing");
  });

  it("accepts the pinned item after the pool retires it", async () => {
    // A regression this PR introduced, found by Codex. The pin replays the same
    // id on every fetch, so if the item is deactivated mid-check-in the save's
    // `is_active = true and rejected = false` check refused the answer with
    // HTTP 400 — for good, leaving the member unable to finish. Re-derivation
    // used to paper over it by silently picking a different item, which is the
    // bug this PR removes, so the fix belongs in the save check.
    respond({
      pins: [pinRow("story_recall_immediate", PINNED_STORY, { item_bank_id: SERVED_ITEM, item_bank_ids: [SERVED_ITEM] })],
      // The pool no longer offers it: the active-only lookup finds nothing.
      itemBank: [],
    });

    const response = await request(app())
      .post(`/api/cognitive-assessment/sessions/${SESSION}/responses`)
      .send({
        taskDefinitionId: "story_recall_immediate",
        responseData: { recall_text: "pinned one and pinned two" },
        itemBankId: SERVED_ITEM,
      });

    expect(response.status, `the member was refused their own pinned item: ${JSON.stringify(response.body)}`)
      .not.toBe(400);
    const written = db.pool.query.mock.calls.find(([sql]) => /insert into public\.cc_task_responses/.test(flat(sql)));
    expect(written, "the answer was never saved").toBeTruthy();
    // Still scored from the pin, so retiring the item changes nothing about it.
    const saved = JSON.parse(String((written![1] as unknown[]).at(-1)));
    expect(saved.total_idea_units).toBe(2);
  });

  it("still refuses an id that was never pinned and is not active", async () => {
    // The guard the pin exemption must not swallow: a client sending some other
    // id gets nothing, because that id was neither served nor is it servable.
    respond({
      pins: [pinRow("story_recall_immediate", PINNED_STORY, { item_bank_id: SERVED_ITEM, item_bank_ids: [SERVED_ITEM] })],
      itemBank: [],
    });

    await request(app())
      .post(`/api/cognitive-assessment/sessions/${SESSION}/responses`)
      .send({
        taskDefinitionId: "story_recall_immediate",
        responseData: { recall_text: "anything" },
        itemBankId: OTHER_ITEM,
      })
      .expect(400);
  });

  it("accepts the pinned rotation form after the pool retires it", async () => {
    // The same regression on the rotation path. Without its own case this half
    // of the exemption had no coverage at all: removing it left every test
    // green.
    respond({
      pins: [pinRow("orientation", { questions: ["What month is it?"] }, { rotation_form_id: SERVED_FORM })],
      itemBank: [],
    });

    const response = await request(app())
      .post(`/api/cognitive-assessment/sessions/${SESSION}/responses`)
      .send({
        taskDefinitionId: "orientation",
        responseData: { answers: ["December"] },
        rotationFormId: SERVED_FORM,
      });

    expect(response.status, `the member was refused their own pinned form: ${JSON.stringify(response.body)}`)
      .not.toBe(400);
  });

  it("still refuses a rotation form that was never pinned and is not active", async () => {
    respond({
      pins: [pinRow("orientation", { questions: ["What month is it?"] }, { rotation_form_id: SERVED_FORM })],
      itemBank: [],
    });

    await request(app())
      .post(`/api/cognitive-assessment/sessions/${SESSION}/responses`)
      .send({
        taskDefinitionId: "orientation",
        responseData: { answers: ["December"] },
        rotationFormId: OTHER_ITEM,
      })
      .expect(400);
  });

  it("holds the answer for review when nothing was pinned", async () => {
    // Falling back to deriving here would be the bug: it scores against
    // whatever the pool says now, and nobody can say what the member saw.
    respond({ pins: [] });

    await request(app())
      .post(`/api/cognitive-assessment/sessions/${SESSION}/responses`)
      .send({
        taskDefinitionId: "story_recall_immediate",
        responseData: { recall_text: "anything" },
        itemBankId: SERVED_ITEM,
      });

    const written = db.pool.query.mock.calls.find(([sql]) => /insert into public\.cc_task_responses/.test(flat(sql)));
    const saved = JSON.parse(String((written![1] as unknown[]).at(-1)));
    expect(saved.score, "an unpinned answer was given a score").toBeNull();
    expect(saved.needs_review).toBe(true);
    expect(saved.scoring_flags).toContain("served_content_missing");
  });

  it("pins every unpinned task when the check-in starts, write-once", async () => {
    respond({ pins: [] });

    await request(app()).post("/api/cognitive-assessment/sessions").send({ language: "en" });

    const write = callMatching(isPinWrite);
    expect(write, "starting a check-in pinned nothing").not.toBeNull();
    // Write-once. Without this a later fetch would overwrite the pin with a
    // fresh selection, which is the original bug with extra storage.
    expect(write!.sql, "the pin is not write-once")
      .toMatch(/on conflict \(session_id, task_definition_id\) do nothing/);
    // Both definitions pinned in one statement, each with its own content.
    expect(write!.params).toContain("story_recall_immediate");
    expect(write!.params).toContain("similarities");
  });

  it("records every id served, whichever shape the task used", async () => {
    // Two shapes, and the first version of this pin only handled one of them.
    // `similarities` is the task whose four prompts were recorded nowhere, so
    // it sets `itemBankIds`; every other item-bank task sets `itemBankId`
    // alone. Reading only the plural pinned an EMPTY array for story recall and
    // the fluency tasks — an item served and nothing recorded, which is exactly
    // the history exposure-aware selection has to read. Codex P2 on #1350.
    respond({ pins: [] });

    await request(app()).post("/api/cognitive-assessment/sessions").send({ language: "en" });

    // Read the insert back as (task -> ids), so each task is judged on its own.
    // A rotation task legitimately pins no item ids; an item-bank task must not.
    const write = callMatching(isPinWrite);
    const COLUMNS = 7;
    const pinnedIdsByTask = new Map<string, string[]>();
    for (let base = 0; base + COLUMNS <= write!.params.length; base += COLUMNS) {
      pinnedIdsByTask.set(String(write!.params[base + 1]), (write!.params[base + 4] ?? []) as string[]);
    }

    // The plural shape: similarities, whose four prompts were recorded nowhere.
    expect(pinnedIdsByTask.get("similarities"), "the similarities item ids were not pinned")
      .toContain(OTHER_ITEM);
    // The singular shape: story recall serves one item and sets `itemBankId`.
    // This is the half that pinned an empty array before Codex's P2.
    expect(pinnedIdsByTask.get("story_recall_immediate"), "a task serving one item pinned no id for it")
      .toContain(SERVED_ITEM);
    // And orientation is rotation-sourced, so no item ids is correct there.
    expect(pinnedIdsByTask.get("orientation")).toEqual([]);
  });

  it("re-reads after pinning, so a lost race keeps the first serve", async () => {
    // Two concurrent fetches both pin; the loser's insert does nothing. Trusting
    // its own insert would make it serve content the member never saw.
    respond({ pins: [] });

    await request(app()).post("/api/cognitive-assessment/sessions").send({ language: "en" });

    const reads = callsMatching(isPinRead);
    expect(reads.length, "the pin was written and then trusted without re-reading").toBeGreaterThanOrEqual(2);
  });

  it("replays the pin on a later fetch instead of selecting again", async () => {
    respond({
      pins: [
        pinRow("story_recall_immediate", PINNED_STORY, { item_bank_id: SERVED_ITEM, item_bank_ids: [SERVED_ITEM] }),
        pinRow("similarities", { items: [{ id: OTHER_ITEM }] }, { item_bank_ids: [OTHER_ITEM] }),
        pinRow("orientation", { questions: ["What month is it?"] }, { rotation_form_id: SERVED_FORM }),
      ],
    });

    const response = await request(app())
      .get(`/api/cognitive-assessment/sessions/${SESSION}`)
      .expect(200);

    expect(callMatching(isPinWrite), "a fully pinned check-in wrote pins again").toBeNull();
    const story = response.body.session.tasks.find((task: { id: string }) => task.id === "story_recall_immediate");
    expect(story.content.title, "the fetch served the pool's story, not the pinned one").toBe(PINNED_STORY.title);
  });
});
