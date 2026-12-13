import { Suspense } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { WIRED } from "./BrainCoachProgramRunner";

/**
 * The engine contract, enforced against every activity in the runner's `WIRED`
 * map.
 *
 * One bug has recurred six times in this layer, in six different disguises:
 * the server serves a value and the client quietly substitutes its own, or
 * serves content and the client adds to it, or records what the member did and
 * the client filters it before sending.
 *
 *   #1319  four findings, all of this shape
 *   #1322  `getFaceNameStudySeconds()` overrode the served 45s with its own
 *          10, so a member got a quarter of the study time the engine chose
 *   #1322  `handleExit` wrote a `face_name_sessions` row with a
 *          client-computed accuracy while on the engine path
 *   #1322  `freshRound` injected distractors the engine never served
 *   —      Remember Later recorded zero taps, because it gated on
 *          `matches_rule`, which the engine redacts
 *   —      Remember Later rendered an untuned filler stream, misaligning every
 *          index in the trace it sent back
 *
 * Each was found by review, one at a time, after it shipped. This holds the
 * invariant mechanically instead:
 *
 *   1. an activity on the engine path touches no legacy table, read or write;
 *   2. it renders the values the engine served, not its own defaults;
 *   3. it renders nothing the engine did not serve;
 *   4. the trace it posts carries no verdict — no accuracy, no score, no
 *      counts of what was right.
 *
 * The registry is imported, not copied, and an activity wired without a
 * fixture here fails. Wiring a new activity therefore costs a contract
 * fixture, which is the only way this keeps holding once nobody remembers why
 * it exists.
 */

// Any access to the legacy per-game tables, or to the legacy session recorder,
// throws. On the engine path neither should be reached at all: the runner owns
// the session and the engine owns the content.
const legacy = vi.hoisted(() => ({
  table: vi.fn((name: string) => {
    throw new Error(`Legacy table access on the engine path: ${name}`);
  }),
  recordCognitiveSession: vi.fn(() => {
    throw new Error("Legacy session write on the engine path");
  }),
}));

vi.mock("../shared/gameDataApi", () => ({ gameData: { table: legacy.table } }));
vi.mock("./gameDataApi", () => ({ gameData: { table: legacy.table } }));
vi.mock("../shared/brainCoachSessions", () => ({ recordCognitiveSession: legacy.recordCognitiveSession }));
vi.mock("./brainCoachSessions", () => ({ recordCognitiveSession: legacy.recordCognitiveSession }));
// Both spellings: components in this tree import the hook as `@/i18n` and as
// a relative path, and a mock registered under only one of them leaves the
// other on the real module, which then warns about a missing i18next instance
// and hands `t` an undefined fallback.
const i18n = vi.hoisted(() => ({
  // t() is called both with and without a fallback in this tree. Returning the
  // fallback alone hands the no-fallback callers undefined, and NumberTrails
  // then crashes formatting it.
  t: (key: string, fallback?: string, params?: Record<string, unknown>) =>
    Object.entries(params ?? {}).reduce(
      (text, [name, value]) => text.replaceAll(`{${name}}`, String(value)),
      fallback ?? key,
    ),
  useLanguage: () => ({ language: "en", t: i18n.t }),
  setLanguage: vi.fn(),
  default: {},
}));
vi.mock("@/i18n", () => i18n);
vi.mock("../../i18n", () => i18n);

/**
 * A key the client must never put in a trace. The server scores from the
 * content item it served; a verdict from the client is the hole the engine
 * exists to close, and one that arrives is ignored — so its presence means the
 * component still believes it is the one marking the work.
 *
 * `completion_time_ms`, `abandoned`, `taps` and the other event fields are
 * facts about what happened, not judgements of it, and are expected.
 */
// `correct` is matched anywhere in the key, not anchored: the first version
// used `^correct$` and sailed past `is_correct`, which is precisely the field
// the legacy face_name contract posted. No field a trace legitimately carries
// contains the word.
// A denominator from the client is a verdict too: the server's rule is that
// the denominator and the expected answer both come from the served payload,
// so a `_total` arriving in a trace means the component counted the work.
const VERDICT = /accuracy|score|verdict|grade|correct|_pct$|_total$|^points$|^errors$|^completed$/i;

function verdictKeys(value: unknown, path = ""): string[] {
  if (Array.isArray(value)) return value.flatMap((item, index) => verdictKeys(item, `${path}[${index}]`));
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([key, child]) => [
      ...(VERDICT.test(key) ? [`${path}${path ? "." : ""}${key}`] : []),
      ...verdictKeys(child, `${path}${path ? "." : ""}${key}`),
    ]);
  }
  return [];
}

/**
 * A phase is a point in the activity where something must be true ON SCREEN.
 *
 * The first version asserted after driving the whole round, so it inspected
 * the result screen and nothing else — which meant it passed with the very
 * regression it was written for. Reintroducing #1322's study-duration bug
 * (ignoring the served 37 and using the local 10) left all ten tests green,
 * because the fixture skipped study before looking. An assertion has to run in
 * the phase where the served value is visible.
 */
type Phase = {
  name: string;
  /** The interaction that reaches this phase. Omitted for the first. */
  enter?: () => Promise<void>;
  /** Text that must be on screen here, because the engine served it. */
  shows?: (string | RegExp)[];
  /** Text that must not be: a local default, or content never served. */
  absent?: (string | RegExp)[];
  /**
   * The COMPLETE set of elements whose test id starts with `prefix`. Catches
   * added content — the distractor `freshRound` invented — which a "shows"
   * list cannot, because it only says what must be present.
   */
  exactly?: { prefix: string; ids: string[] };
  /** Anything the activity needs asserted that text matching cannot express. */
  check?: () => Promise<void>;
};

type Fixture = {
  /** What the engine serves. Values are deliberately unlike any local default. */
  step: Record<string, unknown>;
  /** Runs before mount, for state the activity reads at construction. */
  before?: () => void;
  phases: Phase[];
  /** Exact raw trace for activities whose new wiring is under review. */
  expectedTrace?: unknown;
};

/** Test ids present for a prefix, in document order. */
function idsWithPrefix(prefix: string): string[] {
  return [...document.querySelectorAll(`[data-testid^="${prefix}"]`)]
    .map((element) => element.getAttribute("data-testid") ?? "")
    .map((id) => id.slice(prefix.length));
}

/**
 * The countdown the study screen shows, as a number.
 *
 * Asserted as a number rather than the literal "37s" because the timer starts
 * ticking as soon as the screen appears. What matters is that it came from the
 * served value and not from `getFaceNameStudySeconds()`, which returns 10.
 */
async function studySecondsOnScreen(): Promise<number> {
  const match = await screen.findByText(/^\d+s$/);
  return Number(match.textContent?.replace("s", ""));
}

vi.mock("./listenCloselyAudio", () => ({
  createListenCloselyAudioContext: () => new AudioContext(),
  scheduleListenCloselySoundscape: (ctx:{currentTime:number}, p:{target_sound_character:string}) => {
    expect(["ring","drip"]).toContain(p.target_sound_character);
    setTimeout(()=>{ctx.currentTime=19;},100);
  },
  playListenCloselySound: vi.fn(),
}));

const FIXTURES: Record<string, Fixture> = {
  dual_task_walk: {
    step: {step_index: 0, activity_key:"dual_task_walk", params:{round_duration_ms:3000},
      content:{payload:{start_number:177,answer_count:1,symbol_stream:["A","A"]}}},
    phases: [{name:"served subtraction",enter:async()=>{
      fireEvent.click(await screen.findByText("Start"));
      fireEvent.change(screen.getByRole("spinbutton"),{target:{value:"170"}});
    }, shows:["177","A"]}, {name:"finish",enter:async()=>{
      await act(async()=>{ await vi.advanceTimersByTimeAsync(1700); });
      expect(screen.getByTestId("focus-position")).toHaveTextContent("2 / 2");
      fireEvent.click(screen.getByText("Repeat"));
      await act(async()=>{ await vi.advanceTimersByTimeAsync(1500); });
    }}],
  },
  listen_closely: {
    before:()=>{ vi.stubGlobal("AudioContext",class {
      currentTime=0;
      async resume() {}
      async close() {}
    }); },
    step: {step_index:0,activity_key:"listen_closely",params:{duration_seconds:{max:18}},
      content:{payload:{mode:"find_it",target_sound_character:"ring",target_event_times:[1000]}}},
    phases:[{name:"served target",shows:["Preview ring"]},{name:"listen",enter:async()=>{
      fireEvent.click(screen.getByText("Start"));
      fireEvent.click(await screen.findByText("Heard it"));
      await act(async()=>{await vi.advanceTimersByTimeAsync(200);});
    }}],
  },
  face_name_match: {
    step: {
      step_index: 0,
      activity_key: "face_name_match",
      area: "memory",
      level: 1,
      // 37 is not 10, which is what getFaceNameStudySeconds() returns and what
      // #1322 showed the member instead of the served duration.
      params: { study_seconds: 37, recall_modes: ["name_to_face"] },
      completed: false,
      content: { id: "fixture", content_version: "v1", language: "en", payload: { persona_ids: ["p1", "p2"] } },
      assets: [
        { id: "p1", kind: "persona", labels: { name_en: "Wilhelmina" }, attributes: { avatar_config: {} } },
        { id: "p2", kind: "persona", labels: { name_en: "Bartholomew" }, attributes: { avatar_config: {} } },
      ],
    },
    phases: [
      {
        name: "study",
        enter: async () => { fireEvent.click(await screen.findByTestId("button-face-name-start")); },
        shows: ["Wilhelmina", "Bartholomew"],
        check: async () => {
          const seconds = await studySecondsOnScreen();
          expect(
            seconds,
            `the study countdown started at ${seconds}s. The engine served 37; getFaceNameStudySeconds() returns 10, and #1322 shipped that instead.`,
          ).toBeGreaterThan(20);
        },
      },
      {
        name: "recall",
        enter: async () => { fireEvent.click(await screen.findByTestId("button-face-name-recall")); },
        // Exactly the studied personas as options. An invented distractor is
        // the #1322 freshRound bug, and it would be gone from the screen by
        // the time the round finished.
        exactly: { prefix: "option-face-name-", ids: ["p1", "p2"] },
      },
      {
        name: "answered",
        enter: async () => {
          for (const id of ["p1", "p2"]) {
            const option = await screen.findByTestId(`option-face-name-${id}`);
            await act(async () => { fireEvent.click(option); });
            // Each answer shows feedback for 800ms (1200ms when wrong) before
            // advancing, so the next round only exists once that has run.
            await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
          }
        },
      },
    ],
  },

  number_trails: {
    step: {
      step_index: 0,
      activity_key: "number_trails",
      area: "focus",
      level: 2,
      params: { trail_type: "numeric", par_time_seconds: 41 },
      completed: false,
      content: {
        id: "fixture",
        content_version: "v1",
        language: "en",
        payload: {
          nodes: [
            { label: "1", x: 0.1, y: 0.1 },
            { label: "2", x: 0.5, y: 0.2 },
            { label: "3", x: 0.8, y: 0.6 },
          ],
        },
      },
      assets: [],
    },
    // The intro's start button opens the tutorial on a first visit, so the
    // flag is seeded rather than clicking through a screen with no test ids.
    before: () => { window.localStorage.setItem("numberTrails:tutorialSeen:v1", "true"); },
    phases: [
      {
        name: "playing",
        enter: async () => { fireEvent.click(await screen.findByTestId("button-trail-start")); },
        // Exactly the three served nodes. A locally generated trail of the
        // component's preferred length is what the practice fallback produced,
        // and the trace's indices would then mean something else entirely.
        exactly: { prefix: "node-trail-", ids: ["1", "2", "3"] },
      },
      {
        name: "finished",
        enter: async () => {
          for (const label of ["1", "2", "3"]) {
            const node = await screen.findByTestId(`node-trail-${label}`);
            await act(async () => { fireEvent.click(node); });
          }
        },
      },
    ],
  },

  memory_match: {
    step: {
      step_index: 0,
      activity_key: "memory_match",
      area: "memory",
      level: 1,
      params: {},
      completed: false,
      content: {
        id: "fixture-memory-match",
        content_version: "v1",
        language: "en",
        payload: {
          prompt: "Match only these two served pairs.",
          pair_items: [
            { id: "owl", label: "Owl", emoji: "O" },
            { id: "moon", label: "Moon", emoji: "M" },
          ],
        },
      },
      assets: [],
    },
    phases: [
      {
        name: "board",
        shows: ["Match only these two served pairs."],
        exactly: { prefix: "engine-memory-card-", ids: ["owl-a", "moon-a", "moon-b", "owl-b"] },
      },
      {
        name: "completed",
        enter: async () => {
          for (const [first, second] of [["owl-a", "owl-b"], ["moon-a", "moon-b"]]) {
            fireEvent.click(await screen.findByTestId(`engine-memory-card-${first}`));
            fireEvent.click(await screen.findByTestId(`engine-memory-card-${second}`));
            await act(async () => { await vi.advanceTimersByTimeAsync(200); });
          }
        },
      },
    ],
  },

  word_recall: {
    step: {
      step_index: 0,
      activity_key: "word_recall",
      area: "memory",
      level: 1,
      params: {},
      completed: false,
      content: {
        id: "fixture-word-recall",
        content_version: "v1",
        language: "en",
        payload: {
          prompt: "Remember the served words.",
          words: ["Juniper", "Lantern"],
          distractors: ["Anchor", "Velvet"],
          challenge_kind: "recognition",
        },
      },
      assets: [],
    },
    phases: [
      { name: "study", shows: ["Juniper", "Lantern", "Remember the served words."], absent: ["Anchor", "Velvet"] },
      {
        name: "recall",
        enter: async () => { fireEvent.click(await screen.findByTestId("button-engine-word-recall")); },
        exactly: { prefix: "engine-word-choice-", ids: ["0", "1", "2", "3"] },
      },
      {
        name: "submitted",
        enter: async () => {
          fireEvent.click(await screen.findByTestId("engine-word-choice-0"));
          fireEvent.click(await screen.findByTestId("engine-word-choice-1"));
          fireEvent.click(await screen.findByTestId("button-engine-word-submit"));
        },
      },
    ],
  },

  sequence_memory: {
    step: {
      step_index: 0,
      activity_key: "sequence_memory",
      area: "memory",
      level: 1,
      params: {},
      completed: false,
      content: {
        id: "fixture-sequence-memory",
        content_version: "v1",
        language: "en",
        payload: {
          prompt: "Repeat only the served sequence.",
          tiles: [{ id: "copper", label: "Copper" }, { id: "indigo", label: "Indigo" }],
          sequence: ["copper", "indigo"],
          tempo_ms: 300,
        },
      },
      assets: [],
    },
    phases: [
      {
        name: "ready",
        shows: ["Repeat only the served sequence."],
        exactly: { prefix: "engine-sequence-tile-", ids: ["copper", "indigo"] },
      },
      {
        name: "recall",
        enter: async () => {
          fireEvent.click(await screen.findByTestId("button-engine-sequence-start"));
          await act(async () => { await vi.advanceTimersByTimeAsync(650); });
        },
        shows: ["Your turn"],
      },
      {
        name: "submitted",
        enter: async () => {
          fireEvent.click(await screen.findByTestId("engine-sequence-tile-copper"));
          fireEvent.click(await screen.findByTestId("engine-sequence-tile-indigo"));
        },
      },
    ],
  },
  category_sort: {
    step: {
      step_index: 0,
      activity_key: "category_sort",
      area: "thinking",
      level: 1,
      params: { card_count: { min: 4, max: 4 } },
      completed: false,
      content: {
        id: "fixture-category-sort",
        content_version: "v1",
        language: "en",
        payload: {
          card_ids: ["c1", "c2", "c3", "c4"],
          rules: [
            { rule: "color", switch_after: 2 },
            { rule: "shape", switch_after: 2 },
            { rule: "size", switch_after: 2 },
          ],
        },
      },
      assets: [
        { id: "c1", kind: "card", labels: { label_en: "Card One" }, attributes: { color: "red", shape: "circle", size: "small", semantic_class: "animal" } },
        { id: "c2", kind: "card", labels: { label_en: "Card Two" }, attributes: { color: "blue", shape: "square", size: "large", semantic_class: "food" } },
        { id: "c3", kind: "card", labels: { label_en: "Card Three" }, attributes: { color: "green", shape: "star", size: "medium", semantic_class: "tool" } },
        { id: "c4", kind: "card", labels: { label_en: "Card Four" }, attributes: { color: "yellow", shape: "triangle", size: "small", semantic_class: "plant" } },
      ],
    },
    phases: [
      {
        name: "playing served cards",
        enter: async () => { fireEvent.click(await screen.findByTestId("button-category-sort-start")); },
        exactly: { prefix: "category-sort-card-", ids: ["c1"] },
      },
      {
        name: "submitted raw choices",
        enter: async () => {
          for (const [value, delay] of [["red", 600], ["blue", 2200], ["star", 600], ["triangle", 800]] as const) {
            fireEvent.click(await screen.findByTestId(`option-category-sort-${value}`));
            await act(async () => { await vi.advanceTimersByTimeAsync(delay); });
          }
        },
      },
    ],
  },
  remember_later: {
    step: {
      step_index: 0,
      activity_key: "remember_later",
      area: "memory",
      level: 4,
      params: { round_type: "dual", filler_item_interval_ms: 1550 },
      completed: false,
      content: {
        id: "fixture-remember-later",
        content_version: "v1",
        language: null,
        payload: {
          ongoing_task_rule: "shape_triangle",
          filler_stream: [
            { type: "shape", value: "square" },
            { type: "icon", value: "served-key", icon: "key" },
            { type: "shape", value: "triangle" },
          ],
          intentions: [
            { type: "event", cue_icon: "key", cue_position_index: 1, response_window_items: 1 },
            { type: "time", target_delay_seconds: 3, tolerance_seconds: 1 },
          ],
        },
      },
      assets: [],
    },
    phases: [
      {
        name: "complete served instructions",
        shows: ["See the key", "At about 3 seconds"],
        exactly: { prefix: "remember-later-intention-", ids: ["0", "1"] },
        absent: ["Later in the round"],
      },
      {
        name: "playing",
        enter: async () => {
          fireEvent.click(await screen.findByTestId("button-rl-start"));
          await act(async () => { await vi.advanceTimersByTimeAsync(2500); });
        },
        shows: ["Reminder due? Touch this button"],
      },
      {
        name: "completed raw trace",
        enter: async () => {
          fireEvent.click(await screen.findByTestId("button-rl-intention"));
          await act(async () => { await vi.advanceTimersByTimeAsync(6500); });
        },
      },
    ],
  },
  dual_task_walk: {
    step: {
      step_index: 0,
      activity_key: "dual_task_walk",
      area: "focus",
      level: 1,
      params: { round_duration_ms: 600, symbol_count: { min: 2, max: 2 } },
      completed: false,
      content: {
        id: "fixture-dual-task",
        content_version: "v1",
        language: "en",
        payload: {
          start_number: 113,
          expected_answers: [106],
          symbol_stream: ["§", "¤"],
          match_indices: [1],
        },
      },
      assets: [],
    },
    phases: [
      {
        name: "served round",
        enter: async () => { fireEvent.click(await screen.findByTestId("button-dual-task-start")); },
        absent: ["★", "●", "▲", "■", "♦"],
        check: async () => {
          expect(await screen.findByTestId("dual-task-current-symbol")).toHaveTextContent("§");
          expect(screen.getByTestId("dual-task-math-controls")).toHaveTextContent("113");
        },
      },
      {
        name: "raw answers submitted",
        enter: async () => {
          const decrease = screen.getByRole("button", { name: "brainGames.dualTask.decreaseNumber" });
          for (let index = 0; index < 7; index += 1) fireEvent.click(decrease);
          fireEvent.click(screen.getByTestId("button-dual-task-confirm"));
          await act(async () => { await vi.advanceTimersByTimeAsync(350); });
          fireEvent.click(screen.getByTestId("button-dual-task-tap"));
          await act(async () => { await vi.advanceTimersByTimeAsync(350); });
        },
      },
    ],
    expectedTrace: { serial_answers: [106], match_taps: [1] },
  },
  listen_closely: {
    step: {
      step_index: 0,
      activity_key: "listen_closely",
      area: "focus",
      level: 1,
      params: { duration_seconds: { min: 8, max: 8 }, response_window_ms: 1500 },
      completed: false,
      content: {
        id: "fixture-listen-closely",
        content_version: "v1",
        language: null,
        payload: {
          mode: "count_compare",
          ambient_layer: { type: "soft_room", intensity: "low" },
          distractor_events: [],
          target_sound_character: "ring",
          target_event_times: [1000, 3000],
          second_target_sound_character: "chime",
          second_target_event_times: [2000],
        },
      },
      assets: [],
    },
    before: () => { window.localStorage.setItem("listenClosely:tutorialSeen:v1:synthetic-contract-test", "true"); },
    phases: [
      {
        name: "served soundscape",
        shows: ["ring", "chime"],
        absent: ["drip", "whoosh"],
      },
      {
        name: "listening",
        enter: async () => {
          const start = await screen.findByTestId("button-listen-closely-start");
          await act(async () => {
            fireEvent.click(start);
            await Promise.resolve();
          });
        },
        shows: ["ring / chime"],
      },
      {
        name: "raw counts submitted",
        enter: async () => {
          await act(async () => { await vi.advanceTimersByTimeAsync(8500); });
          await act(async () => {
            fireEvent.change(await screen.findByTestId("listen-count-ring"), { target: { value: "2" } });
            fireEvent.change(await screen.findByTestId("listen-count-chime"), { target: { value: "1" } });
          });
          await act(async () => { fireEvent.click(screen.getByTestId("button-listen-counts-submit")); });
        },
      },
    ],
    expectedTrace: { counts: { ring: 2, chime: 1 } },
  },
};

beforeEach(() => {
  // The activities run countdowns and feedback delays that a phase has to
  // jump. `shouldAdvanceTime` keeps Testing Library's own polling alive while
  // the component's timers are under our control.
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  cleanup();
  window.localStorage.clear();
  legacy.table.mockClear();
  legacy.recordCognitiveSession.mockClear();
});

describe("the runner's registry is fully covered", () => {
  it("has a contract fixture for every wired activity", () => {
    const wired = Object.keys(WIRED).sort();
    const covered = Object.keys(FIXTURES).sort();
    expect(
      wired,
      `Every activity in WIRED needs a fixture in this file. Wiring one without a contract fixture is how the engine-substitution bug reached main six times.\n\n  wired:   ${wired.join(", ") || "(none)"}\n  covered: ${covered.join(", ") || "(none)"}`,
    ).toEqual(covered);
  });

  it("covers the activities that have been wired so far", () => {
    // A guard against the pair above passing because both are empty.
    expect(Object.keys(WIRED).length).toBeGreaterThan(0);
  });
});

describe.each(Object.keys(FIXTURES))("%s on the engine path", (activity) => {
  const fixture = FIXTURES[activity];

  const mount = (traces: unknown[]) => {
    const render_ = WIRED[activity];
    expect(render_, `${activity} is in FIXTURES but not in WIRED — remove the fixture or wire the activity`).toBeTypeOf("function");
    // Every WIRED entry is a React.lazy import, so it suspends on first
    // render and needs the same boundary the runner gives it.
    return render(
      <Suspense fallback={<div>loading</div>}>
        {render_({
          userId: "synthetic-contract-test",
          engineStep: fixture.step as never,
          onEngineTrace: (raw: unknown) => { traces.push(raw); },
          onExit: vi.fn(),
        })}
      </Suspense>,
    );
  };

  /** Mounts and waits for the lazy chunk to resolve. */
  const start = async (traces: unknown[]) => {
    fixture.before?.();
    const view = mount(traces);
    // Cold transforms for a newly wired lazy activity can take longer than
    // Testing Library's 1s default on Windows CI; this waits only for the
    // actual module boundary and does not advance any activity timers.
    await waitFor(() => expect(screen.queryByText("loading")).toBeNull(), { timeout: 5000 });
    return view;
  };

  /** Walks the phases, asserting each one IN that phase rather than after. */
  const walk = async (traces: unknown[]) => {
    await start(traces);
    for (const phase of fixture.phases) {
      const where = `${activity} / ${phase.name}`;
      if (phase.enter) await phase.enter();

      for (const shown of phase.shows ?? []) {
        expect(await screen.findByText(shown), `${where}: the engine served this and it is not on screen: ${shown}`).toBeInTheDocument();
      }
      for (const hidden of phase.absent ?? []) {
        expect(screen.queryByText(hidden), `${where}: on screen but never served: ${hidden}`).toBeNull();
      }
      if (phase.exactly) {
        const { prefix, ids } = phase.exactly;
        await waitFor(() => expect(idsWithPrefix(prefix).length, `${where}: nothing rendered for ${prefix}*`).toBeGreaterThan(0));
        expect(
          idsWithPrefix(prefix).sort(),
          `${where}: the rendered ${prefix}* set is not exactly what the engine served. Extra entries mean the component invented content; missing ones mean it dropped served content.`,
        ).toEqual([...ids].sort());
      }
      await phase.check?.();
    }
  };

  it("touches no legacy table and writes no legacy session row", async () => {
    const traces: unknown[] = [];
    await walk(traces);

    // The mocks throw, so a reached call surfaces as a rejection rather than a
    // silent zero. Assert on the spies too, for the case where a component
    // swallows the error.
    expect(legacy.table).not.toHaveBeenCalled();
    expect(legacy.recordCognitiveSession).not.toHaveBeenCalled();
  });

  it("renders what the engine served, in the phase where it is visible", async () => {
    // The assertions live in the phases; walking them IS the test. A phase
    // with nothing to assert would make this vacuous, so every fixture must
    // assert something somewhere.
    const asserting = fixture.phases.filter((phase) => phase.shows?.length || phase.absent?.length || phase.exactly || phase.check);
    expect(
      asserting.length,
      `${activity} has no phase that asserts anything about what is on screen, so this test would pass whatever the component rendered`,
    ).toBeGreaterThan(0);

    await walk([]);
  });

  it("posts a trace carrying no verdict", async () => {
    const traces: unknown[] = [];
    await walk(traces);

    await waitFor(() => expect(traces.length, `${activity} posted no trace, so the contract is unverified`).toBeGreaterThan(0));

    if (activity === "dual_task_walk") expect(traces).toEqual([{serial_answers:[170],match_taps:[1]}]);
    if (activity === "listen_closely") expect(traces).toEqual([{taps_ms:[0]}]);
    for (const trace of traces) {
      expect(
        verdictKeys(trace),
        `${activity} put a verdict in its trace. The server scores from the content it served and throws this away; sending it means the component still thinks it marks the work.`,
      ).toEqual([]);
    }
    if (fixture.expectedTrace !== undefined) {
      expect(traces).toEqual([fixture.expectedTrace]);
    }
  });
});

it("returns the reported count for each served sound without marking the answer", async () => {
  FIXTURES.listen_closely.before?.();
  const post = vi.fn();
  render(<Suspense fallback={null}>{WIRED.listen_closely({
    userId:"synthetic-contract-test",onExit:vi.fn(),onEngineTrace:post,
    engineStep:{step_index:2,activity_key:"listen_closely",params:{duration_seconds:{max:18}},
      content:{payload:{mode:"count_compare",target_sound_character:"drip",target_event_times:[500],
        second_target_sound_character:"chime",second_target_event_times:[900]}}} as never,
  })}</Suspense>);
  fireEvent.click(await screen.findByText("Start"));
  await act(async()=>{ await vi.advanceTimersByTimeAsync(250); });
  fireEvent.change(await screen.findByLabelText("drip"),{target:{value:"5"}});
  fireEvent.change(screen.getByLabelText("chime"),{target:{value:"2"}});
  fireEvent.click(screen.getByText("Submit"));
  expect(post).toHaveBeenCalledTimes(1);
  expect(post).toHaveBeenCalledWith({counts:{drip:5,chime:2}});
});

describe("the verdict detector itself", () => {
  // If this regex stops matching, every test above passes for the wrong
  // reason — the exact failure mode of the typecheck no-op.
  it("catches the fields the legacy contracts posted", () => {
    expect(verdictKeys({ accuracy_pct: 80 })).toEqual(["accuracy_pct"]);
    expect(verdictKeys({ score: 1 })).toEqual(["score"]);
    expect(verdictKeys({ nodes_correct: 3, nodes_total: 4 })).toEqual(["nodes_correct", "nodes_total"]);
    expect(verdictKeys({ speed_pct: 50 })).toEqual(["speed_pct"]);
    expect(verdictKeys({ completed: true })).toEqual(["completed"]);
    expect(verdictKeys({ picks: [{ is_correct: true }] })).toEqual(["picks[0].is_correct"]);
    expect(verdictKeys({ outer: { combined_accuracy_pct: 9 } })).toEqual(["outer.combined_accuracy_pct"]);
  });

  it("leaves the event fields a trace is supposed to carry", () => {
    expect(verdictKeys({
      taps: [0, 1, 2],
      completion_time_ms: 4200,
      abandoned: false,
      picks: [{ prompt_name: "Wilhelmina", chosen_persona_id: "p1" }],
      ongoing_taps: [1],
      intention_fires: [{ intention_index: 0, at_seconds: 12 }],
      counts: { bell: 3 },
      taps_ms: [100],
    })).toEqual([]);
  });
});
