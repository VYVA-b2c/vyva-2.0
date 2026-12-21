import { describe, expect, it } from "vitest";
import { DOMAIN_TO_AREA, engineAreaForDomain } from "../../../../../shared/brainCoachAreas.js";
import { normalizeContentLanguage } from "../../../../../shared/brainCoachLanguage.js";
import type { ContentAsset, JsonObject } from "../types.js";
import { UNSCORED_ACTIVITIES, hasScorer, scoreStep } from "./index.js";

const ENGINE_AREAS = ["memory", "words", "focus", "thinking", "calm"];

function personas(count: number): ContentAsset[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `p${index}`,
    activityKey: "face_name_match",
    kind: "persona",
    attributes: {},
    labels: { name_es: `Nombre${index}`, name_en: `Name${index}` },
    isActive: true,
  }));
}

const score = (activityKey: string, payload: JsonObject, raw: unknown, assets: ContentAsset[] = []) =>
  scoreStep({ activityKey, payload, assets, language: "es", raw });

describe("number_trails", () => {
  const payload: JsonObject = {
    nodes: [1, 2, 3, 4, 5].map((n) => ({ x: 0.1 * n, y: 0.2, label: String(n) })),
  };

  it("scores a full correct sequence as 100", () => {
    expect(score("number_trails", payload, { taps: [0, 1, 2, 3, 4] }).accuracyPct).toBe(100);
  });

  it("scores an alternating trail the same as a numeric one", () => {
    // Levels 3 to 5 are trail_type 'alternating' (Trail Making B), and that
    // content carries its own letters in the payload. Scoring by index keeps
    // the scorer out of the question entirely: whatever a client renders, and
    // whichever of the two label shapes the item holds, the trace is 0..n-1.
    const alternating: JsonObject = {
      nodes: ["1", "A", "2", "B", "3"].map((label, n) => ({ x: 0.1 * (n + 1), y: 0.3, label })),
    };
    expect(scoreStep({
      activityKey: "number_trails", payload: alternating, assets: [], language: "es",
      params: { trail_type: "alternating", node_count: { min: 5, max: 5 } },
      raw: { taps: [0, 1, 2, 3, 4] },
    }).accuracyPct).toBe(100);
  });

  it("ignores rendered labels sent in place of indices", () => {
    const result = score("number_trails", payload, { taps: ["1", "A", "2", "B"] });
    expect(result.accuracyPct).toBe(0);
  });

  it("scores an empty response as 0", () => {
    expect(score("number_trails", payload, { taps: [] }).accuracyPct).toBe(0);
  });

  it("lets the member carry on after a wrong tap, as the paradigm does", () => {
    // Tapped 5 when 3 was next, then recovered and finished. In Trail Making
    // the examiner points out the slip and the participant continues, so this
    // is a completed trail that cost time — not a 40% one.
    const recovered = score("number_trails", payload, { taps: [0, 1, 4, 2, 3, 4] });
    expect(recovered.accuracyPct).toBe(100);
    // The error is derived from the same trace and spent on score alone.
    expect(recovered.score).toBeLessThan(100);
  });

  it("credits only how far the member actually got", () => {
    // Reaches 2 and never finds the third node. 2 of 5.
    expect(score("number_trails", payload, { taps: [0, 1, 4, 4, 3] }).accuracyPct).toBe(40);
  });

  it("derives the error count from the trace rather than trusting a reported one", () => {
    const clean = score("number_trails", payload, { taps: [0, 1, 2, 3, 4], errors: 9 });
    const messy = score("number_trails", payload, { taps: [0, 4, 1, 4, 2, 3, 4], errors: 0 });
    expect(clean.score).toBe(100);
    expect(messy.accuracyPct).toBe(100);
    expect(messy.score).toBeLessThan(clean.score!);
  });

  it("never lets errors or slowness drive score below half the accuracy", () => {
    const awful = score("number_trails", payload, {
      taps: [0, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 1, 2, 3, 4], completion_time_ms: 600000,
    });
    expect(awful.accuracyPct).toBe(100);
    expect(awful.score).toBe(50);
  });

  it("puts speed in score and never in accuracy", () => {
    const onPar = scoreStep({
      activityKey: "number_trails", payload, assets: [], language: "es",
      params: { par_time_seconds: 30 }, raw: { taps: [0, 1, 2, 3, 4], completion_time_ms: 25000 },
    });
    const slow = scoreStep({
      activityKey: "number_trails", payload, assets: [], language: "es",
      params: { par_time_seconds: 30 }, raw: { taps: [0, 1, 2, 3, 4], completion_time_ms: 90000 },
    });
    expect(onPar.accuracyPct).toBe(100);
    expect(slow.accuracyPct).toBe(100);
    expect(onPar.score).toBe(100);
    expect(slow.score!).toBeLessThan(100);
    // Slow but correct is never worse than half; the leveller reads accuracy.
    expect(slow.score!).toBeGreaterThanOrEqual(50);
  });

  it("leaves score equal to accuracy when there is no par time to compare", () => {
    const result = score("number_trails", payload, { taps: [0, 1, 2, 3, 4], completion_time_ms: 90000 });
    expect(result.score).toBe(result.accuracyPct);
  });

  it("takes the denominator from the served payload, not the response", () => {
    // A response claiming one tap out of a one-node trail is still 1 of 5.
    expect(score("number_trails", payload, { taps: [0], nodes_total: 1, accuracy_pct: 100 }).accuracyPct).toBe(20);
  });
});

describe("face_name_match", () => {
  const payload: JsonObject = { persona_ids: ["p0", "p1", "p2", "p3", "p4"] };
  const assets = personas(5);

  it("scores every name matched to the right persona as 100", () => {
    const picks = payload.persona_ids as string[];
    expect(score("face_name_match", payload, {
      picks: picks.map((id, index) => ({ prompt_name: `Nombre${index}`, chosen_persona_id: id })),
    }, assets).accuracyPct).toBe(100);
  });

  it("scores an empty picks list as 0", () => {
    expect(score("face_name_match", payload, { picks: [] }, assets).accuracyPct).toBe(0);
  });

  it("resolves the name through the assets, so a mismatched pick does not count", () => {
    expect(score("face_name_match", payload, {
      picks: [{ prompt_name: "Nombre0", chosen_persona_id: "p1" }],
    }, assets).accuracyPct).toBe(0);
  });

  it("discards a pick naming a persona that was not served", () => {
    expect(score("face_name_match", payload, {
      picks: [{ prompt_name: "Nombre0", chosen_persona_id: "p0" }, { prompt_name: "Intruder", chosen_persona_id: "p9" }],
    }, assets).accuracyPct).toBe(20);
  });

  it("gives exhaustive guessing no advantage", () => {
    // Every persona offered for every prompt: 25 picks, no knowledge.
    const ids = payload.persona_ids as string[];
    const everything = ids.flatMap((_, index) =>
      ids.map((id) => ({ prompt_name: `Nombre${index}`, chosen_persona_id: id })));
    const result = score("face_name_match", payload, { picks: everything }, assets);
    // The first valid pick per prompt is the answer, so guessing scores like
    // guessing: one in five right by luck of ordering, not five in five.
    expect(result.accuracyPct).toBe(20);
  });

  it("takes the first valid pick per prompt and ignores retries", () => {
    const result = score("face_name_match", payload, {
      picks: [
        { prompt_name: "Nombre0", chosen_persona_id: "p1" },
        { prompt_name: "Nombre0", chosen_persona_id: "p0" },
      ],
    }, assets);
    expect(result.accuracyPct).toBe(0);
  });

  it("cannot be scored when the served personas have no assets", () => {
    const result = score("face_name_match", payload, { picks: [] }, []);
    expect(result.accuracyPct).toBeNull();
    expect(result.unscoreable).toBeTruthy();
  });
});

describe("remember_later", () => {
  const payload: JsonObject = {
    ongoing_task_rule: "shape_circle",
    filler_stream: [
      { type: "shape", value: "circle", matches_rule: true },
      { type: "shape", value: "triangle", matches_rule: false },
      { type: "shape", value: "circle", matches_rule: true },
    ],
    intentions: [{ type: "time", target_delay_seconds: 40, tolerance_seconds: 5 }],
  };

  it("scores an intention fired inside its window as 100", () => {
    expect(score("remember_later", payload, {
      ongoing_taps: [0, 2], intention_fires: [{ intention_index: 0, at_seconds: 42 }],
    }).accuracyPct).toBe(100);
  });

  it("scores an intention fired outside its tolerance as 0", () => {
    expect(score("remember_later", payload, {
      ongoing_taps: [0, 2], intention_fires: [{ intention_index: 0, at_seconds: 60 }],
    }).accuracyPct).toBe(0);
  });

  it("scores an empty response as 0", () => {
    expect(score("remember_later", payload, {}).accuracyPct).toBe(0);
  });

  it("scores an event intention by its cue position and window", () => {
    // Half the served intentions are this shape, not time-based.
    const eventPayload: JsonObject = {
      ...payload,
      intentions: [{ type: "event", cue_icon: "key", cue_position_index: 1, response_window_items: 1 }],
    };
    expect(score("remember_later", eventPayload, {
      intention_fires: [{ intention_index: 0, at_filler_index: 2 }],
    }).accuracyPct).toBe(100);
    // Acting before the cue appears is guessing, not remembering.
    expect(score("remember_later", eventPayload, {
      intention_fires: [{ intention_index: 0, at_filler_index: 0 }],
    }).accuracyPct).toBe(0);
    // Outside the window.
    expect(score("remember_later", eventPayload, {
      intention_fires: [{ intention_index: 0, at_filler_index: 3 }],
    }).accuracyPct).toBe(0);
  });

  it("scores a mixed round over both kinds of intention", () => {
    const mixed: JsonObject = {
      ...payload,
      intentions: [
        { type: "time", target_delay_seconds: 40, tolerance_seconds: 5 },
        { type: "event", cue_position_index: 1, response_window_items: 1 },
      ],
    };
    expect(score("remember_later", mixed, {
      intention_fires: [
        { intention_index: 0, at_seconds: 41 },
        { intention_index: 1, at_filler_index: 1 },
      ],
    }).accuracyPct).toBe(100);
    expect(score("remember_later", mixed, {
      intention_fires: [{ intention_index: 0, at_seconds: 41 }],
    }).accuracyPct).toBe(50);
  });

  it("leaves an intention it cannot judge out of the denominator", () => {
    // Never count our own coverage gap against the member.
    const unknown: JsonObject = {
      ...payload,
      intentions: [
        { type: "time", target_delay_seconds: 40, tolerance_seconds: 5 },
        { type: "semaphore", whatever: true },
      ],
    };
    expect(score("remember_later", unknown, {
      intention_fires: [{ intention_index: 0, at_seconds: 40 }],
    }).accuracyPct).toBe(100);
  });

  it("cannot be scored when no intention is judgeable at all", () => {
    const result = score("remember_later", { ...payload, intentions: [{ type: "semaphore" }] }, {});
    expect(result.accuracyPct).toBeNull();
    expect(result.unscoreable).toBeTruthy();
  });

  it("keeps the ongoing task out of accuracy and in score", () => {
    const clean = score("remember_later", payload, {
      ongoing_taps: [0, 2], intention_fires: [{ intention_index: 0, at_seconds: 40 }],
    });
    const withFalseAlarms = score("remember_later", payload, {
      ongoing_taps: [0, 1, 2], intention_fires: [{ intention_index: 0, at_seconds: 40 }],
    });
    expect(clean.accuracyPct).toBe(withFalseAlarms.accuracyPct);
    expect(withFalseAlarms.score!).toBeLessThan(clean.score!);
  });
});

describe("dual_task_walk", () => {
  const payload: JsonObject = {
    start_number: 114,
    expected_answers: [107, 100, 93],
    symbol_stream: ["●", "★", "★", "■", "■"],
    match_indices: [2, 4],
  };

  it("scores both sub-tasks correct as 100", () => {
    expect(score("dual_task_walk", payload, {
      serial_answers: [107, 100, 93], match_taps: [2, 4],
    }).accuracyPct).toBe(100);
  });

  it("averages the two sub-tasks equally", () => {
    // Serial perfect, repeats missed entirely: 100 and 0.
    expect(score("dual_task_walk", payload, {
      serial_answers: [107, 100, 93], match_taps: [],
    }).accuracyPct).toBe(50);
  });

  it("compares serial answers position by position", () => {
    expect(score("dual_task_walk", payload, {
      serial_answers: [100, 93, 86], match_taps: [2, 4],
    }).accuracyPct).toBe(50);
  });

  it("penalises taps outside the served repeats", () => {
    const clean = score("dual_task_walk", payload, { serial_answers: [107, 100, 93], match_taps: [2, 4] });
    const noisy = score("dual_task_walk", payload, { serial_answers: [107, 100, 93], match_taps: [2, 4, 1, 3] });
    expect(noisy.accuracyPct!).toBeLessThan(clean.accuracyPct!);
  });
});

describe("listen_closely", () => {
  const countCompare: JsonObject = {
    mode: "count_compare",
    target_sound_character: "drip",
    target_event_times: [2542, 9043, 16064],
    second_target_sound_character: "chime",
    second_target_event_times: [3103, 8054, 13005, 17956],
  };
  const single: JsonObject = {
    mode: "single",
    target_sound_character: "drip",
    target_event_times: [2000, 9000, 16000],
  };

  it("scores both counts right as 100", () => {
    expect(score("listen_closely", countCompare, { counts: { drip: 3, chime: 4 } }).accuracyPct).toBe(100);
  });

  it("scores one count right as 50", () => {
    expect(score("listen_closely", countCompare, { counts: { drip: 3, chime: 9 } }).accuracyPct).toBe(50);
  });

  it("takes the true counts from the payload, not the response", () => {
    expect(score("listen_closely", countCompare, { counts: {}, accuracy_pct: 100 }).accuracyPct).toBe(0);
  });

  it("counts a tap inside the level window as a hit", () => {
    const result = scoreStep({
      activityKey: "listen_closely", payload: single, assets: [], language: "es",
      params: { response_window_ms: 1500 }, raw: { taps_ms: [2100, 9200, 16400] },
    });
    expect(result.accuracyPct).toBe(100);
  });

  it("does not count a tap outside the window", () => {
    const result = scoreStep({
      activityKey: "listen_closely", payload: single, assets: [], language: "es",
      params: { response_window_ms: 200 }, raw: { taps_ms: [5000, 12000, 19000] },
    });
    expect(result.accuracyPct).toBe(0);
  });

  it("cannot judge a single-mode tap without a response window", () => {
    const result = scoreStep({
      activityKey: "listen_closely", payload: single, assets: [], language: "es",
      params: {}, raw: { taps_ms: [2100] },
    });
    expect(result.accuracyPct).toBeNull();
    expect(result.unscoreable).toContain("response_window_ms");
  });

  it("will not let one tap claim two targets", () => {
    const result = scoreStep({
      activityKey: "listen_closely", payload: single, assets: [], language: "es",
      params: { response_window_ms: 20000 }, raw: { taps_ms: [2000] },
    });
    // A window wide enough to cover every target still credits one hit.
    expect(result.accuracyPct).toBeCloseTo(33.33, 1);
  });
});

describe("server-owned memory games", () => {
  it("scores Memory Match from every reveal and the served pair count", () => {
    const payload: JsonObject = { pair_items: [{ id: "a" }, { id: "b" }, { id: "c" }] };
    const result = score("memory_match", payload, {
      // Three matches and one failed attempt: 3 / (3 served pairs + 1 error).
      reveals: ["a", "a", "b", "c", "b", "b", "c", "c"],
      accuracy_pct: 100,
    });
    expect(result.accuracyPct).toBe(75);
    expect(result.score).toBe(90);
  });

  it("rewards completion while keeping memory efficiency independent of elapsed time", () => {
    const ids = ["a", "b", "c", "d", "e", "f"];
    const payload: JsonObject = { pair_items: ids.map(id => ({ id })) };
    const reveals = [...Array.from({ length: 14 }, () => ["a", "b"]).flat(), ...ids.flatMap(id => [id, id])];
    expect(score("memory_match", payload, { reveals, elapsed_ms: 1000 })).toMatchObject({ accuracyPct: 30, score: 72 });
    expect(score("memory_match", payload, { reveals, elapsed_ms: 120000 })).toMatchObject({ accuracyPct: 30, score: 72 });
    expect(score("memory_match", payload, { reveals: ["a", "a"] })).toMatchObject({ accuracyPct: 16.67, score: 16.67 });
    expect(score("memory_match", payload, { reveals: [] })).toMatchObject({ accuracyPct: 0, score: 0 });
  });

  it("does not credit the same Memory Match pair twice", () => {
    const payload: JsonObject = { pair_items: [{ id: "a" }, { id: "b" }] };
    expect(score("memory_match", payload, { reveals: ["a", "a", "a", "a", "b", "b"] }).accuracyPct).toBeCloseTo(66.67, 1);
  });

  it("scores Word Recall from served words and raw selections", () => {
    const payload: JsonObject = { words: ["Café", "Garden", "Clock"], challenge_kind: "recognition" };
    expect(score("word_recall", payload, { selected_words: ["cafe", "Garden", "River"], score: 100 }).accuracyPct).toBe(50);
  });

  it("adds the served order requirement for an ordered Word Recall item", () => {
    const payload: JsonObject = { words: ["one", "two", "three"], challenge_kind: "order" };
    expect(score("word_recall", payload, { selected_words: ["three", "two", "one"] }).accuracyPct).toBe(80);
    expect(score("word_recall", payload, { selected_words: ["one", "two", "three"] }).accuracyPct).toBe(100);
  });

  it("scores Sequence Memory against the server-served direction", () => {
    const payload: JsonObject = { sequence: ["leaf", "sun", "drop"], reverse: true };
    expect(score("sequence_memory", payload, { taps: ["drop", "sun", "leaf"], correct: 0 }).accuracyPct).toBe(100);
    expect(score("sequence_memory", payload, { taps: ["leaf", "sun", "drop"], correct: 3 }).accuracyPct).toBeCloseTo(33.33, 1);
  });

  it("registers all three new scorers", () => {
    for (const key of ["memory_match", "word_recall", "sequence_memory"]) expect(hasScorer(key)).toBe(true);
  });
});

describe("category_sort", () => {
  const assets: ContentAsset[] = [
    ["c1", { color: "red", shape: "circle", size: "small", semantic_class: "animal" }],
    ["c2", { color: "blue", shape: "square", size: "large", semantic_class: "food" }],
    ["c3", { color: "green", shape: "star", size: "medium", semantic_class: "tool" }],
    ["c4", { color: "yellow", shape: "triangle", size: "small", semantic_class: "plant" }],
    ["c5", { color: "purple", shape: "circle", size: "large", semantic_class: "building" }],
    ["c6", { color: "orange", shape: "diamond", size: "medium", semantic_class: "nature" }],
  ].map(([id, attributes]) => ({
    id: id as string,
    activityKey: "category_sort",
    kind: "card",
    attributes: attributes as JsonObject,
    labels: {},
    isActive: true,
  }));
  const payload: JsonObject = {
    card_ids: assets.map((asset) => asset.id),
    rules: [
      { rule: "color", switch_after: 2 },
      { rule: "shape", switch_after: 2 },
      { rule: "semantic_group", semantic_group_value: "living", switch_after: 2 },
    ],
  };
  const perfect = ["red", "blue", "star", "triangle", "non_living", "non_living"];
  const choices = (values: string[]) => ({
    choices: values.map((chosen_category, index) => ({ card_id: assets[index].id, chosen_category })),
  });

  it("derives a perfect composite and both rule switches server-side", () => {
    const result = score("category_sort", payload, choices(perfect), assets);
    expect(result).toEqual({ accuracyPct: 100, score: 1000 });
  });

  it("uses every served card as the denominator when choices are missing", () => {
    const result = score("category_sort", payload, choices(perfect.slice(0, 2)), assets);
    expect(result.accuracyPct).toBeCloseTo(16.67, 2);
    expect(result.score).toBe(200);
  });

  it("takes only the first choice per card so retries cannot inflate performance", () => {
    const raw = choices(perfect);
    raw.choices.unshift({ card_id: "c1", chosen_category: "blue" });
    const result = score("category_sort", payload, raw, assets);
    expect(result.accuracyPct).toBeLessThan(100);
    expect(result.score).toBeLessThan(1000);
  });

  it("ignores client verdicts and summary scores", () => {
    const result = score("category_sort", payload, {
      choices: [], accuracy_pct: 100, flexibility_pct: 100, score: 1000, correct: true,
    }, assets);
    expect(result).toEqual({ accuracyPct: 0, score: 0 });
  });

  it("derives the nature semantic grouping from card assets", () => {
    const semanticPayload: JsonObject = {
      card_ids: ["c3", "c6", "c1", "c2"],
      rules: [
        { rule: "semantic_group", semantic_group_value: "nature", switch_after: 2 },
        { rule: "color", switch_after: 2 },
      ],
    };
    const result = score("category_sort", semanticPayload, { choices: [
      { card_id: "c3", chosen_category: "man_made" },
      { card_id: "c6", chosen_category: "nature" },
      { card_id: "c1", chosen_category: "red" },
      { card_id: "c2", chosen_category: "blue" },
    ] }, assets);
    expect(result).toEqual({ accuracyPct: 100, score: 1000 });
  });

  it("derives switch handling from the first two cards after a switch", () => {
    const result = score("category_sort", payload, choices([
      "red", "blue", "wrong", "wrong", "circle", "diamond",
    ]), assets);
    expect(result.accuracyPct).toBeCloseTo(33.34, 2);
    expect(result.score).toBe(400);
  });

  it("is unscoreable when a served card asset is missing", () => {
    const result = score("category_sort", payload, choices(perfect), assets.slice(0, -1));
    expect(result.accuracyPct).toBeNull();
    expect(result.unscoreable).toContain("missing");
  });

  it("is registered as a server-owned scorer", () => {
    expect(hasScorer("category_sort")).toBe(true);
  });
});

describe("scoreStep", () => {
  it("never returns a client-reported accuracy", () => {
    const payload: JsonObject = { nodes: [{ x: 0, y: 0, label: "1" }] };
    // The legacy contract shape carries no trace, so there is nothing to
    // verify: unscoreable, which the leveller skips. Not the claimed 100.
    const claimed = score("number_trails", payload, { accuracy_pct: 100, correct: 10, attempted: 10 });
    expect(claimed.accuracyPct).toBeNull();
    expect(claimed.unscoreable).toBeTruthy();
    // With the real contract present but answering nothing, it is a real 0.
    const empty = score("number_trails", payload, { taps: [], accuracy_pct: 100 });
    expect(empty.accuracyPct).toBe(0);
  });

  it("covers every scored activity of the two runnable programs", () => {
    // Memory and Focus has an area:focus slot and focus holds three
    // activities, so a gap here means a null-accuracy step whenever the slot
    // filler picks the one that was missed.
    for (const key of ["face_name_match", "remember_later", "number_trails", "dual_task_walk", "listen_closely", "category_sort"]) {
      expect(hasScorer(key), `${key} has no scorer`).toBe(true);
    }
    expect(hasScorer("breath_garden")).toBe(false);
    expect(UNSCORED_ACTIVITIES.has("breath_garden")).toBe(true);
  });

  it("returns a null accuracy, not a claimed one, for unscored activities", () => {
    const result = score("breath_garden", {}, { accuracy_pct: 100 });
    expect(result.accuracyPct).toBeNull();
    expect(result.unscoreable).toBeUndefined();
  });

  it("cannot score a step that was served no content item", () => {
    expect(scoreStep({
      activityKey: "number_trails", payload: null, assets: [], language: "es", raw: { taps: ["1"] },
    }).accuracyPct).toBeNull();
  });
});

describe("engineAreaForDomain", () => {
  it("maps every known domain into one of the five engine areas", () => {
    for (const domain of Object.keys(DOMAIN_TO_AREA)) {
      const area = engineAreaForDomain(domain);
      // arousal_regulation has no BrainCoachArea but is calm to the engine.
      expect(area, `domain ${domain} has no engine area`).not.toBeNull();
      expect(ENGINE_AREAS, `domain ${domain} mapped outside the five`).toContain(area);
    }
  });

  it("maps divergent thinking to words, not thinking", () => {
    expect(engineAreaForDomain("divergent_thinking")).toBe("words");
  });

  it("returns null for an unknown domain rather than guessing", () => {
    expect(engineAreaForDomain("telepathy")).toBeNull();
    expect(engineAreaForDomain(null)).toBeNull();
  });
});

describe("normalizeContentLanguage", () => {
  it("normalises the dirty values profiles actually holds", () => {
    expect(normalizeContentLanguage("Spanish")).toBe("es");
    expect(normalizeContentLanguage("English")).toBe("en");
    expect(normalizeContentLanguage("en")).toBe("en");
    expect(normalizeContentLanguage("de-DE")).toBe("de");
  });

  it("prefers the first value that resolves", () => {
    expect(normalizeContentLanguage(null, "German")).toBe("de");
    expect(normalizeContentLanguage("nonsense", "English")).toBe("en");
  });

  it("falls back to Spanish when nothing resolves", () => {
    expect(normalizeContentLanguage(undefined, "")).toBe("es");
  });
});
