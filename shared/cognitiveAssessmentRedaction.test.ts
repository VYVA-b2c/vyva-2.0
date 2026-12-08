import { describe, expect, it } from "vitest";
import {
  DEFERRED_SCORER_OWNED_CONTENT_KEYS,
  SCORER_OWNED_CONTENT_KEYS,
  findScorerOwnedKeys,
  redactRunnerTaskContent,
  redactScorerOwnedKeys,
} from "./cognitiveAssessmentRedaction.js";

/**
 * The server→client contract for Cognitive Compass.
 *
 * Runs in the `shared` vitest project, which CI DOES run — unlike the 232
 * server tests it does not. That placement is deliberate: a guard CI cannot see
 * is decoration, which this repository has learned three times.
 *
 * Fixtures mirror the real content shapes, read from the live database by key
 * name on 8 Dec 2026, with invented values. They carry no real item content.
 *
 * Each expectation below was written against a deliberately broken redactor
 * first, because a guard verified only by watching it go green proves nothing:
 *
 *   * returning the input unchanged fails every "removes" case;
 *   * recursing into objects but not arrays fails the similarities case, which
 *     is the one that matters most — the rubric is nested inside `items[]`;
 *   * stripping only top-level keys fails the same case;
 *   * mutating instead of copying fails the non-mutation case, which is what
 *     protects the pin.
 */

// Shapes as the database holds them; values invented.
const storyContent = {
  title: "Invented Title",
  body: "An invented sentence about an invented thing.",
  word_count: 7,
  estimated_grade_level: 5,
  idea_units: ["unit_one", "unit_two"],
};

const similaritiesContent = {
  items: [
    {
      id: "11111111-1111-4111-8111-111111111111",
      difficultyTier: 1,
      content: {
        pair: ["inventa", "inventb"],
        difficulty_tier: 1,
        scoring_rubric: "invented rubric",
        abstract_answer_examples: ["invented abstract"],
        concrete_answer_examples: ["invented concrete"],
      },
    },
  ],
};

const semanticContent = {
  category: "invented category",
  acceptable_responses_reference: ["invented one", "invented two"],
};

const clockContent = {
  target_time: "0:00",
  target_times: ["0:00", "1:11", "2:22", "3:33"],
  languages: { en: { wizard_prompt: "Set the clock to {time}." } },
};

describe("removes every scoring key the client must not see", () => {
  it("story recall: keeps the story, drops the idea units", () => {
    const out = redactScorerOwnedKeys(storyContent);
    expect(out.title).toBe("Invented Title");
    expect(out.body).toBe(storyContent.body);
    expect(out).not.toHaveProperty("idea_units");
  });

  it("delayed recall: drops the idea units it used to send explicitly", () => {
    // The sharpest case — the server sent the scoring key to the page asking
    // the member to recall the story without looking back.
    const delayed = { delayed: true, title: "Invented Title", idea_units: ["a", "b"], prompt: "…" };
    const out = redactScorerOwnedKeys(delayed);
    expect(out).not.toHaveProperty("idea_units");
    expect(out.title).toBe("Invented Title");
    expect(out.prompt).toBe("…");
  });

  it("similarities: keeps the pair, drops the rubric and both answer lists — nested", () => {
    // Nested one level inside items[]. A top-level strip passes the other
    // cases and misses this one, which is the largest answer key in the payload.
    const out = redactScorerOwnedKeys(similaritiesContent);
    const item = out.items[0]!.content as Record<string, unknown>;
    expect(item.pair).toEqual(["inventa", "inventb"]);
    expect(item).not.toHaveProperty("scoring_rubric");
    expect(item).not.toHaveProperty("abstract_answer_examples");
    expect(item).not.toHaveProperty("concrete_answer_examples");
    expect(findScorerOwnedKeys(out)).toEqual([]);
  });

  it("semantic fluency: keeps the category, drops the validity list", () => {
    const out = redactScorerOwnedKeys(semanticContent);
    expect(out.category).toBe("invented category");
    expect(out).not.toHaveProperty("acceptable_responses_reference");
  });

  it("clock drawing: keeps the selected target, drops all four options", () => {
    const out = redactScorerOwnedKeys(clockContent);
    expect(out.target_time).toBe("0:00");
    expect(out).not.toHaveProperty("target_times");
    expect(out).not.toHaveProperty("target_time_options");
    // The prompt the client renders must survive.
    expect(out.languages.en.wizard_prompt).toBe("Set the clock to {time}.");
  });

  it("phonemic fluency: nothing to remove, and nothing removed", () => {
    expect(redactScorerOwnedKeys({ letter: "X" })).toEqual({ letter: "X" });
  });
});

describe("the properties that make it safe to apply at the response boundary", () => {
  it("does not mutate its input, because the same object is pinned", () => {
    // `pinServedContent` writes the full task; the response redacts a copy. A
    // mutating redactor would make that correct only while the pin happens to
    // be written first.
    const input = structuredClone(similaritiesContent);
    redactScorerOwnedKeys(input);
    expect(input).toEqual(similaritiesContent);
    expect((input.items[0]!.content as Record<string, unknown>).scoring_rubric).toBe("invented rubric");
  });

  it("recurses through arrays as well as objects", () => {
    const nested = { a: [{ b: [{ idea_units: ["x"], keep: 1 }] }] };
    expect(findScorerOwnedKeys(redactScorerOwnedKeys(nested))).toEqual([]);
    expect(redactScorerOwnedKeys(nested).a[0]!.b[0]!.keep).toBe(1);
  });

  it("leaves primitives, nulls and empty content alone", () => {
    expect(redactScorerOwnedKeys(null)).toBeNull();
    expect(redactScorerOwnedKeys("x")).toBe("x");
    expect(redactScorerOwnedKeys(7)).toBe(7);
    // Typed rather than a bare literal: the route passes a runner task, whose
    // `content` is declared, and an inline literal would be excess-property
    // checked against the generic constraint instead.
    const contentless: { id: string; content?: unknown } = { id: "t" };
    expect(redactRunnerTaskContent(contentless)).toEqual({ id: "t", content: {} });
  });

  it("reports where a leaked key sits, not merely that one exists", () => {
    expect(findScorerOwnedKeys(similaritiesContent))
      .toContain("$.items[0].content.scoring_rubric");
  });
});

describe("the contract itself", () => {
  it("rejects every scorer-owned key from a full runner payload", () => {
    // The whole-payload assertion. One task of each shape, redacted the way the
    // route redacts them, and then swept recursively.
    const tasks = [
      { id: "story_recall_immediate", content: storyContent },
      { id: "story_recall_delayed", content: { delayed: true, idea_units: ["a"] } },
      { id: "similarities", content: similaritiesContent },
      { id: "fluency_semantic", content: semanticContent },
      { id: "fluency_phonemic", content: { letter: "X" } },
      { id: "clock_drawing", content: clockContent },
    ].map(redactRunnerTaskContent);

    expect(findScorerOwnedKeys(tasks)).toEqual([]);
  });

  it("names a key once, so the two lists cannot both claim it", () => {
    const overlap = SCORER_OWNED_CONTENT_KEYS
      .filter((key) => (DEFERRED_SCORER_OWNED_CONTENT_KEYS as readonly string[]).includes(key));
    expect(overlap).toEqual([]);
  });
});

describe("digit span is NOT covered yet — tripwire for Stage 0b", () => {
  // Deliberately asserts the gap, so this test fails the moment digit span is
  // fixed and forces the lists and the docs to be updated together. A silent
  // pass here would let someone read the redaction above and conclude the whole
  // instrument is covered.
  //
  // Why it is deferred: digit span is an adaptive ladder, not a selection. A
  // correct answer moves to the next longer length; a wrong one retries the
  // same length using the SECOND sequence. Both per length are in use, so a
  // stable per-session pick would change the measurement rather than the
  // payload. Bounding it to one trial needs stepwise serving.
  it("still sends the trial sequences, by design, until stepwise serving lands", () => {
    const digitSpan = { forward_trials: [{ length: 3, sequences: ["0-0-0"] }], backward_trials: [] };
    const out = redactScorerOwnedKeys(digitSpan);
    expect(out).toHaveProperty("forward_trials");
    expect(out).toHaveProperty("backward_trials");
  });

  it("records the deferred keys so the gap is discoverable in code", () => {
    expect([...DEFERRED_SCORER_OWNED_CONTENT_KEYS]).toEqual(["forward_trials", "backward_trials"]);
  });
});
