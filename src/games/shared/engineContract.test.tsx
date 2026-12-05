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
  useLanguage: () => ({ language: "en", t: (key: string, fallback?: string) => fallback ?? key }),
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

type Fixture = {
  /** What the engine serves. Values are deliberately unlike any local default. */
  step: Record<string, unknown>;
  /** Shown because the engine served it. */
  servedShows: (string | RegExp)[];
  /**
   * Must NOT be shown: either a local default the component could fall back
   * to, or content the engine did not serve.
   */
  neverShows: (string | RegExp)[];
  /** Runs before mount, for state the activity reads at construction. */
  before?: () => void;
  /** Drives the activity far enough to post a trace. */
  play?: (helpers: { traces: unknown[] }) => Promise<void>;
};

const FIXTURES: Record<string, Fixture> = {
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
    servedShows: ["Wilhelmina", "Bartholomew"],
    // A third persona would mean the component invented a distractor, as
    // freshRound did.
    neverShows: [/Rosalind/],
    play: async () => {
      fireEvent.click(await screen.findByTestId("button-face-name-start"));
      await screen.findByText("Wilhelmina");
      // The ready button calls beginRecall directly, so the study countdown
      // does not have to be waited out or faked.
      fireEvent.click(await screen.findByTestId("button-face-name-recall"));
      // One round per studied persona, answered in served order. Each answer
      // shows feedback for 800ms (1200ms when wrong) before advancing, so the
      // round after it only exists once that timer has run.
      for (const id of ["p1", "p2"]) {
        const option = await screen.findByTestId(`option-face-name-${id}`);
        await act(async () => { fireEvent.click(option); });
        await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
      }
    },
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
    // The served nodes, and only the served nodes: three, not a locally
    // generated trail of the component's preferred length.
    servedShows: [],
    neverShows: [],
    // The intro's start button opens the tutorial on a first visit, so the
    // flag is seeded rather than clicking through a screen with no test ids.
    before: () => { window.localStorage.setItem("numberTrails:tutorialSeen:v1", "true"); },
    play: async () => {
      fireEvent.click(await screen.findByTestId("button-trail-start"));
      for (const label of ["1", "2", "3"]) {
        const node = await screen.findByTestId(`node-trail-${label}`);
        await act(async () => { fireEvent.click(node); });
      }
    },
  },
};

// `shouldAdvanceTime` keeps real time moving so Testing Library's polling
// still resolves, while `advanceTimersByTimeAsync` can jump a component's own
// feedback delays instead of the suite waiting them out.
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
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
    await waitFor(() => expect(screen.queryByText("loading")).toBeNull());
    return view;
  };

  it("touches no legacy table and writes no legacy session row", async () => {
    const traces: unknown[] = [];
    await start(traces);
    if (fixture.play) await fixture.play({ traces });

    // The mocks throw, so a reached call surfaces as a rejection rather than a
    // silent zero. Assert on the spies too, for the case where a component
    // swallows the error.
    expect(legacy.table).not.toHaveBeenCalled();
    expect(legacy.recordCognitiveSession).not.toHaveBeenCalled();
  });

  it("renders what the engine served and not its own defaults", async () => {
    const traces: unknown[] = [];
    await start(traces);
    if (fixture.play) await fixture.play({ traces });

    for (const shown of fixture.servedShows) {
      expect(await screen.findByText(shown), `served value missing from the screen: ${shown}`).toBeInTheDocument();
    }
    for (const hidden of fixture.neverShows) {
      expect(screen.queryByText(hidden), `the component showed something the engine did not serve: ${hidden}`).toBeNull();
    }
  });

  it("posts a trace carrying no verdict", async () => {
    const traces: unknown[] = [];
    await start(traces);
    if (!fixture.play) return;
    await fixture.play({ traces });

    await waitFor(() => expect(traces.length, `${activity} posted no trace, so the contract is unverified`).toBeGreaterThan(0));

    for (const trace of traces) {
      expect(
        verdictKeys(trace),
        `${activity} put a verdict in its trace. The server scores from the content it served and throws this away; sending it means the component still thinks it marks the work.`,
      ).toEqual([]);
    }
  });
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
