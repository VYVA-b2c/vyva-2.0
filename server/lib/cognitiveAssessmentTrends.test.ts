import { describe, expect, it } from "vitest";
import {
  buildCognitiveAssessmentTrendPayload,
  cognitiveTaskSignal,
  type CognitiveTrendResponseRow,
  type CognitiveTrendSession,
} from "./cognitiveAssessmentTrends.js";

function session(id: string, day: number, responseCount = 0): CognitiveTrendSession {
  const dayText = String(day).padStart(2, "0");
  return {
    id,
    started_at: `2026-07-${dayText}T09:45:00.000Z`,
    completed_at: `2026-07-${dayText}T10:00:00.000Z`,
    input_mode: "wizard",
    language: "en",
    response_count: responseCount,
  };
}

function response(
  sessionId: string,
  taskId: string,
  responseData: Record<string, unknown>,
  displayOrder = 1,
): CognitiveTrendResponseRow {
  return {
    session_id: sessionId,
    task_definition_id: taskId,
    completed_at: "2026-07-08T10:00:00.000Z",
    response_data: responseData,
    domain: null,
    display_order: displayOrder,
  };
}

describe("cognitive assessment trends", () => {
  it("returns recent completed sessions in chronological order", () => {
    const sessions = [session("s7", 7, 7), session("s6", 6, 6), session("s5", 5, 5), session("s4", 4, 4), session("s3", 3, 3), session("s2", 2, 2), session("s1", 1, 1)];
    const payload = buildCognitiveAssessmentTrendPayload(sessions, new Map(), 12);

    expect(payload.trendPoints.map((point) => point.sessionId)).toEqual(["s1", "s2", "s3", "s4", "s5", "s6", "s7"]);
    expect(payload.domainTrendSeries.find((series) => series.domainId === "memory")?.points.map((point) => point.sessionId))
      .toEqual(["s1", "s2", "s3", "s4", "s5", "s6", "s7"]);
    expect(payload.trendPoints[payload.trendPoints.length - 1]).toMatchObject({
      sessionId: "s7",
      completionPercent: 58,
      completedSteps: 7,
    });
    expect(payload.historyInsights.map((insight) => insight.sessionId)).toEqual(["s1", "s2", "s3", "s4", "s5", "s6", "s7"]);
  });

  it("derives domain trends from raw saved responses", () => {
    const sessions = [session("latest", 8), session("previous", 1)];
    const responsesBySession = new Map<string, CognitiveTrendResponseRow[]>([
      ["previous", [
        response("previous", "story_recall_immediate", { word_count: 12 }, 2),
        response("previous", "fluency_semantic", { unique_responses: ["cat", "dog", "bird"] }, 3),
        response("previous", "digit_span", { longest_span_forward: 3, longest_span_backward: 2 }, 4),
      ]],
      ["latest", [
        response("latest", "story_recall_immediate", { word_count: 18 }, 2),
        response("latest", "fluency_semantic", { unique_responses: ["cat", "dog", "bird", "fish", "horse"] }, 3),
        response("latest", "digit_span", { longest_span_forward: 4, longest_span_backward: 3 }, 4),
        response("latest", "similarities", { score: 6, max_score: 8 }, 5),
        response("latest", "mood_screen", { answers: [1, 2], score: 3 }, 9),
      ]],
    ]);

    const payload = buildCognitiveAssessmentTrendPayload(sessions, responsesBySession, 12);

    expect(payload.domainTrends.find((trend) => trend.domainId === "memory")).toMatchObject({
      latestRawValue: 18,
      previousRawValue: 12,
      direction: "up",
      valueLabel: "18 words",
    });
    expect(payload.domainTrends.find((trend) => trend.domainId === "language")).toMatchObject({
      latestRawValue: 5,
      previousRawValue: 3,
      direction: "up",
    });
    expect(payload.domainTrends.find((trend) => trend.domainId === "attention")).toMatchObject({
      latestRawValue: 7,
      previousRawValue: 5,
      valueLabel: "7 span total",
    });
    expect(payload.domainTrends.find((trend) => trend.domainId === "daily_context")).toMatchObject({
      latestRawValue: 3,
      previousRawValue: null,
      direction: "new",
    });
    expect(payload.domainTrendSeries.find((series) => series.domainId === "memory")?.points).toEqual([
      {
        sessionId: "previous",
        completedAt: "2026-07-01T10:00:00.000Z",
        rawValue: 12,
        valueLabel: "12 words",
      },
      {
        sessionId: "latest",
        completedAt: "2026-07-08T10:00:00.000Z",
        rawValue: 18,
        valueLabel: "18 words",
      },
    ]);
  });

  it("prefers story idea-unit counts over word-count fallback", () => {
    const signal = cognitiveTaskSignal(response("latest", "story_recall_immediate", {
      word_count: 27,
      idea_units_recalled: 4,
      recalled_idea_units: ["subject_elaine", "main_object_window_curtain", "action_clipped", "location_kitchen"],
      total_idea_units: 22,
      scoring_method: "idea_unit_match",
    }, 2));

    expect(signal).toMatchObject({
      taskId: "story_recall_immediate",
      kind: "count",
      rawValue: 4,
      valueLabel: "4 details",
    });
  });

  it("keeps story word-count fallback signals for older or opaque responses", () => {
    const signal = cognitiveTaskSignal(response("latest", "story_recall_immediate", {
      word_count: 11,
      idea_units_recalled: null,
      recalled_idea_units: [],
      total_idea_units: 2,
      scoring_method: "word_count_fallback",
    }, 2));

    expect(signal).toMatchObject({
      taskId: "story_recall_immediate",
      kind: "count",
      rawValue: 11,
      valueLabel: "11 words",
    });
  });

  it("derives personal baseline bands, quality, and context insight from recent checks", () => {
    const sessions = [session("s1", 1), session("s2", 2), session("s3", 3), session("latest", 4)];
    const qualityResponses = (sessionId: string, storyWords: number, contextScore: number) => [
      response(sessionId, "story_recall_immediate", { word_count: storyWords }, 2),
      response(sessionId, "fluency_semantic", { unique_responses: ["cat", "dog", "bird", "fish"] }, 3),
      response(sessionId, "fluency_phonemic", { unique_responses: ["fan", "farm", "fall"] }, 4),
      response(sessionId, "digit_span", { longest_span_forward: 4, longest_span_backward: 3 }, 5),
      response(sessionId, "similarities", { score: 6, max_score: 8 }, 6),
      response(sessionId, "clock_drawing", { notes: "saved" }, 7),
      response(sessionId, "mood_screen", { score: contextScore }, 9),
      response(sessionId, "sleep_energy", { score: contextScore }, 10),
      response(sessionId, "function_iadl", { score: 2 }, 11),
    ];
    const responsesBySession = new Map<string, CognitiveTrendResponseRow[]>([
      ["s1", qualityResponses("s1", 10, 2)],
      ["s2", qualityResponses("s2", 12, 2)],
      ["s3", qualityResponses("s3", 11, 2)],
      ["latest", qualityResponses("latest", 18, 5)],
    ]);

    const payload = buildCognitiveAssessmentTrendPayload(sessions, responsesBySession, 12);

    // Three earlier checks is a range, not grounds for a verdict: under
    // exchangeability a stable member lands outside the min-max of three
    // priors 2/4 of the time. The range is reported; the direction is not.
    expect(payload.baselineBands.find((band) => band.domainId === "memory")).toMatchObject({
      status: "context",
      valueLabel: "18 words",
      rangeLabel: "10-12",
      detail: "Range across 3 earlier checks. Reading a change needs more checks.",
    });
    expect(payload.checkQuality).toMatchObject({
      status: "good",
      label: "Good comparison",
    });
    expect(payload.checkQuality.factors).toContain("9/12 steps");
    expect(payload.checkQuality.factors).toContain("5 thinking domains");
    expect(payload.checkQuality.factors).toContain("Same language");
    expect(payload.checkQuality.factors).toContain("Same input mode");
    expect(payload.checkQuality.factors).toContain("Similar time of day");
    expect(payload.checkQuality.factors).toContain("One sitting");
    expect(payload.contextInsight).toMatchObject({
      tone: "changed",
      label: "Context and thinking changed",
    });
    expect(payload.contextInsight.relatedSignals).toContain("Mood check: 5");
    expect(payload.historyInsights.find((insight) => insight.sessionId === "latest")).toMatchObject({
      completionPercent: 75,
      thinkingDomainCount: 5,
      biggestChangeLabel: "Memory +7",
      contextLabel: "Context changed",
      comparisonLabel: "Compared with previous",
    });
  });

  /**
   * The band's whole job is to say when a check sits outside a member's own
   * usual range, and the rate at which it says that wrongly is set by how many
   * earlier checks the range is drawn from: exactly 2/(n+1) for a member whose
   * signals have not changed. These pin the boundary from both sides, because
   * a threshold with no test either side of it drifts.
   */
  describe("directional bands need enough earlier checks to mean anything", () => {
    const storySessions = (count: number) => Array.from({ length: count }, (_, index) => session(`s${index + 1}`, index + 1));
    const storyResponses = (ids: string[], words: (index: number) => number) =>
      new Map(ids.map((id, index) => [id, [response(id, "story_recall_immediate", { word_count: words(index) }, 2)]]));

    /** `count` checks, all but the last at 10-12 words, the last at `latestWords`. */
    const memoryBand = (count: number, latestWords: number) => {
      const sessions = storySessions(count);
      const ids = sessions.map((item) => item.id);
      const responses = storyResponses(ids, (index) => (index === count - 1 ? latestWords : 10 + (index % 3)));
      const payload = buildCognitiveAssessmentTrendPayload(sessions, responses, 12);
      return payload.baselineBands.find((band) => band.domainId === "memory");
    };

    it("holds back a direction one check short of the threshold", () => {
      // 19 checks is 18 earlier ones: 2/19 of stable members would be flagged.
      const band = memoryBand(19, 40);
      expect(band).toMatchObject({ status: "context", sampleSize: 19 });
      expect(band?.detail).toBe("Range across 18 earlier checks. Reading a change needs more checks.");
      // The range is still reported — withholding the verdict is not
      // withholding the data.
      expect(band?.rangeLabel).toBe("10-12");
    });

    it("reports above once the range is wide enough to support it", () => {
      const band = memoryBand(20, 40);
      expect(band).toMatchObject({
        status: "above",
        sampleSize: 20,
        detail: "Above recent usual range.",
        rangeLabel: "10-12",
      });
    });

    it("reports below on the same footing", () => {
      expect(memoryBand(20, 2)).toMatchObject({ status: "below", detail: "Below recent usual range." });
    });

    it("reports usual when the latest check sits inside the range", () => {
      expect(memoryBand(20, 11)).toMatchObject({ status: "usual", detail: "Within recent usual range." });
    });

    it("keeps enough sessions in the band window for the threshold to be reachable", () => {
      // The regression this guards: the route loaded 12 sessions and the
      // payload sliced to 12, so no member could ever accumulate 19 earlier
      // checks and `above`/`below` were unreachable. A window that cannot
      // reach the threshold turns the whole feature into dead code, which is
      // harder to notice than a wrong verdict.
      const band = memoryBand(30, 40);
      expect(band?.status).toBe("above");
      expect(band?.sampleSize, "the band window must hold more than the threshold needs").toBeGreaterThan(19);
    });
  });

  it("does not create fake scores when a clock drawing only has saved text", () => {
    const signal = cognitiveTaskSignal(response("latest", "clock_drawing", {
      text: "clock looked round",
      word_count: 3,
      score: 1,
      target_time: "10:10",
    }));

    expect(signal).toMatchObject({
      taskId: "clock_drawing",
      kind: "saved",
      rawValue: null,
      valueLabel: "saved",
    });
  });

  it("returns first-check trend data for one saved session", () => {
    const sessions = [session("first", 8)];
    const responsesBySession = new Map<string, CognitiveTrendResponseRow[]>([
      ["first", [
        response("first", "story_recall_immediate", { word_count: 20 }, 2),
      ]],
    ]);

    const payload = buildCognitiveAssessmentTrendPayload(sessions, responsesBySession, 12);

    expect(payload.trendPoints).toHaveLength(1);
    expect(payload.trendPoints[0]).toMatchObject({
      sessionId: "first",
      completionPercent: 8,
      domainCount: 1,
    });
    expect(payload.domainTrends.find((trend) => trend.domainId === "memory")).toMatchObject({
      direction: "new",
      latestRawValue: 20,
    });
  });
});
