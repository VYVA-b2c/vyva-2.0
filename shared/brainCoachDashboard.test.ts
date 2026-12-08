import { describe, expect, it } from "vitest";
import {
  accuracy, contributions, deriveLiveRow, describeScore, findings, headline, isLiveState, memberTrend, orderEvents,
  participation, previousPeriod, STALE_AFTER_MS, summariseScore, suppressCount, VOICE_ACTIVITIES,
  type DetailFact, type EventFact, type SessionFact,
} from "./brainCoachDashboard";

const T0 = new Date("2026-12-04T10:00:00Z");
const min = (m: number) => new Date(T0.getTime() + m * 60_000);

let n = 0;
const detail = (o: Partial<DetailFact> = {}): DetailFact => ({
  detailId: `d${++n}`, stepId: `st${n}`, sessionId: "s1", activityKey: "reverse_digits", level: 2, language: "en-GB",
  mode: "voice", programKey: "p", contentVersion: "v1", itemRef: null, deviceType: "ios", status: "confirmed",
  points: 1, maxPoints: 1, hintUsed: false, attemptKind: "independent_first", at: min(1), synthetic: false, ...o,
});
const ev = (seq: number, eventType: EventFact["eventType"], at: Date, extra: Partial<EventFact> = {}): EventFact =>
  ({ seq, eventType, occurredAt: at, stepIndex: null, activityKey: null, level: null, ...extra });
const session = (o: Partial<SessionFact> = {}): SessionFact => ({
  id: "s1", startedAt: T0, completedAt: null, abandoned: false, lastEventAt: T0, mode: "voice", language: "en-GB",
  programKey: "p", deviceType: "ios", synthetic: false, events: [ev(1, "session_started", T0)],
  currentActivityKey: "reverse_digits", currentLevel: 2, currentStepIndex: 0, stepsPlanned: 2, ...o,
});

describe("agreed voice categories", () => {
  it("maps eleven activities into Memory, Focus, Logic, Growth", () => {
    // Eleven since migration 0133 registered `instruction_follow` and
    // `odd_one_out`. They are registered INACTIVE with no content pointers, so
    // nothing renders them yet — they are listed because `activityLabel()`
    // falls back to the raw key and `categoryOf()` returns null for anything
    // absent here, which would surface as "odd_one_out" on a member-facing
    // surface the moment they are referenced.
    //
    // The category keys stay internal: `logic` displays as "Thinking" and
    // `growth` as "Curiosity & Wellbeing" via CATEGORY_LABEL.
    const by = (c: string) => VOICE_ACTIVITIES.filter((a) => a.category === c).map((a) => a.label);
    expect(by("memory")).toEqual(["Reverse Digits", "Immediate Story Recall", "Word Position"]);
    expect(by("focus")).toEqual(["Target Counting", "Instruction Following"]);
    expect(by("logic")).toEqual([
      "Spoken Riddles", "Number Sequences", "Remaining-Item Arithmetic", "Opposites", "Odd One Out",
    ]);
    expect(by("growth")).toEqual(["Curious Minds"]);
    expect(VOICE_ACTIVITIES).toHaveLength(11);
  });
});

describe("worked example: a story with two questions", () => {
  const pending = detail({ detailId: "q2", stepId: "story", detailKey: undefined, status: "pending_review", points: 0, maxPoints: 1, activityKey: "immediate_story_recall" } as never);
  const one = detail({ detailId: "q1", stepId: "story", status: "confirmed", points: 1, maxPoints: 1, activityKey: "immediate_story_recall" });

  it("says 1 of 2 points confirmed · 1 awaiting review", () => {
    expect(describeScore([one, pending])).toBe("1 of 2 points confirmed · 1 awaiting review");
  });
  it("keeps the unreliable response out of the accuracy denominator", () => {
    const s = summariseScore([one, pending]);
    expect(s.confirmedMax).toBe(1);
    expect(accuracy(s)).toBe(1); // not 50%: the pending response is not an error
  });
  it("updates exactly once when resolved, even if the correction is delivered twice", () => {
    const apply = (rows: DetailFact[], resolutionIds: string[]) => {
      const seen = new Set<string>();
      return rows.map((d) => {
        if (d.detailId !== "q2" || d.status !== "pending_review") return d;
        const id = resolutionIds.find((r) => !seen.has(r));
        if (!id) return d;
        seen.add(id);
        return { ...d, status: "confirmed" as const, points: 0 }; // reviewer: not recalled
      });
    };
    const resolved = apply([one, pending], ["r1", "r1"]);
    expect(describeScore(resolved)).toBe("1 of 2 points confirmed");
    expect(accuracy(summariseScore(resolved))).toBe(0.5);
    const p = { from: T0, to: min(60) };
    const h = headline(resolved, [session()], p);
    expect(h.independentPoints).toMatchObject({ n: 1, d: 2 });
    expect(h.pendingReview).toBe(0);
  });
});

describe("headline metrics", () => {
  const p = { from: T0, to: min(60) };
  const rows = [
    detail({ points: 1 }),
    detail({ points: 0 }),
    detail({ points: 1, hintUsed: true }),                    // assisted: excluded from independent
    detail({ points: 1, attemptKind: "repeat" }),             // repeat: excluded
    detail({ status: "pending_review", points: 0 }),          // unresolved: not an error
    detail({ status: "skipped", points: 0 }),
    detail({ status: "technical_failure", points: 0 }),
    detail({ activityKey: "immediate_story_recall", points: 1, maxPoints: 2 }), // partial credit
  ];
  it("counts independent correct with denominators", () => {
    const h = headline(rows, [session({ completedAt: min(5) }), session({ id: "s2" })], p);
    expect(h.independentCorrect).toMatchObject({ n: 1, d: 3 });
    expect(h.independentPoints).toMatchObject({ n: 2, d: 4 });  // partial credit preserved (1 of 2)
    expect(h.completedSessions).toMatchObject({ n: 1, d: 2 });
    expect(h.unresolved).toMatchObject({ n: 1, d: 8 });
    expect(h.skipped).toBe(1);
    expect(h.technicalFailures).toBe(1);
    expect(h.hintUse).toMatchObject({ n: 1, d: 6 });
  });
  it("leaves accuracy inapplicable for Curious Minds", () => {
    const h = headline([detail({ activityKey: "curious_minds", points: 0 })], [session()], p);
    expect(h.independentCorrect.d).toBe(0);
    expect(h.independentCorrect.pct).toBeNull();
  });
  it("shows participation for Curious Minds", () => {
    const part = participation([detail({ activityKey: "curious_minds", points: 0, status: "confirmed" })], [session()], p);
    expect(part.find((c) => c.category === "growth")).toMatchObject({ sessions: 1, responses: 1 });
  });
});

describe("comparison and contributions", () => {
  it("compares with the preceding equivalent period and ranks contributors", () => {
    const cur = { from: min(60), to: min(120) };
    expect(previousPeriod(cur)).toEqual({ from: T0, to: min(60) });
    const rows = [
      detail({ at: min(10), points: 1 }), detail({ at: min(11), points: 1 }),
      detail({ at: min(70), points: 0 }), detail({ at: min(71), points: 1 }),
    ];
    const c = contributions(rows, cur, "independentCorrect");
    expect(c[0]).toMatchObject({ activityKey: "reverse_digits", level: 2, deltaPoints: -50 });
    expect(c[0]!.current).toMatchObject({ n: 1, d: 2 });
    expect(c[0]!.previous).toMatchObject({ n: 2, d: 2 });
  });
});

describe("live state", () => {
  const now = min(5);
  it("only says listening/answering when the client reported it", () => {
    const base = session({ events: [ev(1, "session_started", T0), ev(2, "step_presented", min(1), { activityKey: "reverse_digits", level: 2 })] });
    expect(deriveLiveRow(base, 0, "S-1", now).state).toBe("in_progress");
    const listening = session({ events: [...base.events, ev(3, "listening", min(2))] });
    expect(deriveLiveRow(listening, 0, "S-1", now).state).toBe("listening");
  });
  it("marks awaiting review, disconnected and technical issue from evidence", () => {
    expect(deriveLiveRow(session(), 2, "S-1", now).state).toBe("awaiting_review");
    const disc = session({ events: [ev(1, "session_started", T0), ev(2, "disconnected", min(3))] });
    expect(deriveLiveRow(disc, 0, "S-1", now).state).toBe("disconnected");
    const tf = session({ events: [ev(1, "session_started", T0), ev(2, "transcription_failed", min(3))] });
    expect(deriveLiveRow(tf, 0, "S-1", now).state).toBe("technical_issue");
  });
  it("never shows yesterday's abandoned session as live", () => {
    const old = session({ startedAt: new Date(T0.getTime() - 86_400_000), events: [ev(1, "session_started", new Date(T0.getTime() - 86_400_000))] });
    const row = deriveLiveRow(old, 0, "S-1", now);
    expect(row.state).toBe("stale");
    expect(isLiveState(row.state)).toBe(false);
  });
  it("goes stale exactly after the inactivity window", () => {
    const s = session({ events: [ev(1, "session_started", T0)] });
    expect(deriveLiveRow(s, 0, "S", new Date(T0.getTime() + STALE_AFTER_MS)).state).toBe("in_progress");
    expect(deriveLiveRow(s, 0, "S", new Date(T0.getTime() + STALE_AFTER_MS + 1)).state).toBe("stale");
  });
  it("is stable under duplicate and out-of-order delivery", () => {
    const a = ev(2, "listening", min(2)), b = ev(3, "answering", min(3));
    const inOrder = orderEvents([ev(1, "session_started", T0), a, b]);
    const shuffled = orderEvents([b, a, ev(1, "session_started", T0), a, b]);
    expect(shuffled.map((e) => e.seq)).toEqual(inOrder.map((e) => e.seq));
    expect(shuffled).toHaveLength(3);
  });
  it("a reconnect after a disconnect restores a live state", () => {
    const s = session({ events: [ev(1, "session_started", T0), ev(2, "disconnected", min(2)), ev(3, "reconnected", min(3))] });
    expect(deriveLiveRow(s, 0, "S", now).state).toBe("in_progress");
  });
});

describe("member trend", () => {
  const mk = (i: number, pts = 1) => detail({ sessionId: `m${i}`, at: min(i), points: pts });
  it("shows Building baseline when evidence is sparse", () => {
    const t = memberTrend([mk(1), mk(2)], { activityKey: "reverse_digits", level: 2, language: "en-GB", mode: "voice" });
    expect(t.status).toBe("building_baseline");
    expect(t.points).toEqual([]);
    expect(t.note).toMatch(/Building baseline/);
  });
  it("compares only comparable, independent first attempts", () => {
    const rows = [mk(1), mk(2), mk(3), mk(4),
      detail({ sessionId: "x", level: 3 }), detail({ sessionId: "y", language: "de-DE" }),
      detail({ sessionId: "z", hintUsed: true }), detail({ sessionId: "w", attemptKind: "repeat" }),
      detail({ sessionId: "v", status: "pending_review", points: 0 })];
    const t = memberTrend(rows, { activityKey: "reverse_digits", level: 2, language: "en-GB", mode: "voice" });
    expect(t.eligibleAttempts).toBe(4);
    expect(t.status).toBe("ready");
  });
});

describe("attention worklist", () => {
  const p = { from: T0, to: min(60) };
  const label = (id: string) => `L-${id}`;
  it("flags an item that repeatedly produces ambiguous answers, with sample size", () => {
    const rows = [1, 2, 3, 4].map((i) => detail({ sessionId: `s${i}`, itemRef: "item-abcdef12", status: i <= 2 ? "pending_review" : "confirmed", points: i <= 2 ? 0 : 1 }));
    const f = findings(rows, [], p, label);
    expect(f[0]).toMatchObject({ kind: "content", sample: { n: 2, d: 4 } });
    expect(f[0]!.nextAction).toBeTruthy();
  });
  it("flags transcription failures on one device type, and not below the sample floor", () => {
    const many = Array.from({ length: 10 }, (_, i) => detail({ sessionId: `s${i}`, deviceType: "android", status: i < 3 ? "technical_failure" : "confirmed", points: i < 3 ? 0 : 1 }));
    expect(findings(many, [], p, label).find((f) => f.kind === "interaction")?.title).toMatch(/android/);
    expect(findings(many.slice(0, 5), [], p, label)).toEqual([]);
  });
  it("flags reconnect problems that leave sessions unfinished", () => {
    const ss = [1, 2, 3].map((i) => session({ id: `r${i}`, events: [ev(1, "session_started", T0), ev(2, "disconnected", min(2))] }));
    expect(findings([], ss, p, label).find((f) => f.id === "reconnect-unfinished")?.sample).toMatchObject({ n: 3, d: 3 });
  });
});

describe("small groups", () => {
  it("suppresses counts of 1–4 and keeps 0 and ≥5", () => {
    expect(suppressCount(0)).toBe(0);
    expect(suppressCount(3)).toBe("fewer than 5");
    expect(suppressCount(5)).toBe(5);
  });
});

import { ALL_ACTIVITIES, TOUCH_ACTIVITIES, VOICE_ACTIVITIES as VA, categoryOf as catOf, activityLabel as actLabel } from "./brainCoachDashboard";
describe("touch activities in the registry", () => {
  it("maps every touch game to the agreed category", () => {
    expect(catOf("face_name_match")).toBe("memory"); expect(catOf("remember_later")).toBe("memory");
    expect(catOf("listen_closely")).toBe("focus"); expect(catOf("number_trails")).toBe("focus"); expect(catOf("dual_task_walk")).toBe("focus");
    expect(catOf("category_sort")).toBe("logic"); expect(catOf("breath_garden")).toBe("growth");
  });
  it("keeps voice mapping and has no duplicate keys", () => {
    expect(catOf("reverse_digits")).toBe("memory"); expect(actLabel("number_trails")).toBe("Number Trails");
    expect(new Set(ALL_ACTIVITIES.map((a) => a.key)).size).toBe(VA.length + TOUCH_ACTIVITIES.length);
    expect(catOf("not_a_game")).toBeNull();
  });
});
