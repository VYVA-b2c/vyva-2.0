import { describe, expect, it } from "vitest";

import {
  ALLOWED_DETAIL_KEYS,
  ALLOWED_RAW_KEYS,
  CONFIRMED,
  KNOWN_STATUSES,
  READER_CONJUNCTS,
  checkCaregiverBaseUrl,
  checkCaregiverDay,
  checkCaregiverOverview,
  checkCaregiverResponse,
  checkCompleted,
  checkContentAlignment,
  checkReaderContract,
  checkDetailsConfirmed,
  checkIntendedSession,
  checkNoLeaks,
  checkStepPlan,
  checkSynthetic,
  isClean,
  langPrefix,
  runChecks,
  unexpectedKeys,
  // @ts-expect-error -- .mjs module without types, same as bcContentDrift.mjs
} from "./voiceSessionChecks.mjs";

type Finding = { code: string; message: string };
const codes = (f: Finding[]) => f.map((x) => x.code);

// A clean German session: four steps matching the plan, every detail
// confirmed, content active and aligned, nothing sensitive stored.
const PLAN = ["c0", "c1", "c2", "c3"];

const session = () => ({
  id: "s1",
  profile_id: "dev-synthetic-studio-1",
  is_synthetic: true,
  mode: "voice",
  language: "de-DE",
  completed_at: "2026-12-11T15:00:00.000Z",
  abandoned: false,
  metadata: { program_key: "voice_practice_de_v1", voice_api: "v1", voice_content_ids: PLAN },
});

const steps = () =>
  PLAN.map((id, i) => ({
    step_index: i,
    activity_key: ["reverse_digits", "target_count", "immediate_story_recall", "spoken_riddles"][i],
    level: i === 3 ? null : 1,
    content_item_id: id,
    completed: true,
    raw_response: {
      voice_details: [{ detail_key: "answer", status: "confirmed", points: 1, max_points: 1 }],
    },
  }));

const details = () =>
  steps().map((s) => ({
    step_index: s.step_index,
    activity_key: s.activity_key,
    detail_key: "answer",
    status: "confirmed",
    points: 1,
    max_points: 1,
    response_mode: "voice",
    failure_reason: null,
  }));

const contentRows = () =>
  steps().map((s) => ({
    content_item_id: s.content_item_id,
    activity_key: s.activity_key,
    level: s.level ?? 1,
    language: "de",
    is_active: true,
    editorial_engine_level: s.level ?? 1,
    is_voice_pointer: true,
  }));

const readerRows = () =>
  PLAN.map((id) => ({
    content_item_id: id,
    scorer_key: "accepted_phrase",
    scorer_version: 2,
    max_points: 1,
    editorial_found: true,
    activity_matches: true,
    version_matches: true,
    level_matches: true,
    activity_row_found: true,
    content_active: true,
    activity_active: true,
    activity_voice_capable: true,
    activity_no_screen: true,
    delivery_mode_voice: true,
    locale_matches: true,
    language_matches: true,
    scorer_gate_ok: true,
  }));

const options = {
  expectedProgramKey: "voice_practice_de_v1",
  expectedLanguage: "de",
  expectedStepCount: 4,
  readerRows: readerRows(),
};

const clean = () => ({ session: session(), steps: steps(), details: details(), contentRows: contentRows(), options });

describe("voiceSessionChecks — the clean case", () => {
  it("passes a correct German session", () => {
    expect(runChecks(clean())).toEqual([]);
  });

  it("fails the whole run when the reader contract was never evaluated", () => {
    // Absent reader rows must fail rather than be treated as satisfied.
    const c = clean();
    c.options = { ...c.options, readerRows: [] };
    expect(codes(runChecks(c))).toContain("reader_contract_unevaluated");
  });

  it("fails the whole run when a served row fails one reader conjunct", () => {
    const c = clean();
    c.options = {
      ...c.options,
      readerRows: readerRows().map((r, i) => (i === 1 ? { ...r, version_matches: false } : r)),
    };
    expect(codes(runChecks(c))).toContain("reader_version_mismatch");
  });

  it("accepts a bare two-letter session language against a full tag", () => {
    // 4 legacy bc_sessions rows hold 'en' rather than 'en-GB'. Comparing
    // literally would fail them for no reason.
    expect(langPrefix("de-DE")).toBe("de");
    expect(langPrefix("de")).toBe("de");
    const s = { ...session(), language: "de" };
    expect(codes(checkIntendedSession(s, options))).toEqual([]);
  });
});

// --------------------------------------------------------------------------
// The negative cases. Each is a session that must NOT be certified.
// --------------------------------------------------------------------------

describe("voiceSessionChecks — non-synthetic", () => {
  it("rejects is_synthetic false", () => {
    expect(codes(checkSynthetic({ ...session(), is_synthetic: false }))).toEqual(["not_synthetic"]);
  });

  it("rejects is_synthetic null", () => {
    expect(codes(checkSynthetic({ ...session(), is_synthetic: null }))).toEqual(["not_synthetic"]);
  });

  it("does NOT accept a dev-synthetic- profile id as a substitute", () => {
    // The column is what the writer sets; the prefix is a naming convention,
    // and a convention is not a guarantee. There is no override flag.
    const s = { ...session(), is_synthetic: false, profile_id: "dev-synthetic-studio-9" };
    expect(codes(checkSynthetic(s))).toEqual(["not_synthetic"]);
  });

  it("fails the whole run on a non-synthetic session", () => {
    const c = clean();
    c.session.is_synthetic = false;
    expect(codes(runChecks(c))).toContain("not_synthetic");
  });
});

describe("voiceSessionChecks — wrong session selected", () => {
  it("rejects a touch-mode session", () => {
    expect(codes(checkIntendedSession({ ...session(), mode: "touch" }, options))).toContain("not_voice_mode");
  });

  it("rejects a session that is not Voice API v1", () => {
    const s = session();
    s.metadata.voice_api = "v0";
    expect(codes(checkIntendedSession(s, options))).toContain("not_voice_api_v1");
  });

  it("rejects a different programme, which a newest-session lookup would return", () => {
    const s = session();
    s.metadata.program_key = "studio_story_rehearsal_v1";
    expect(codes(checkIntendedSession(s, options))).toContain("wrong_programme");
  });

  it("rejects a missing program_key", () => {
    const s = session();
    delete (s.metadata as Record<string, unknown>).program_key;
    expect(codes(checkIntendedSession(s, options))).toContain("no_program_key");
  });
});

describe("voiceSessionChecks — wrong language", () => {
  it("rejects a Spanish session when German was asked for", () => {
    const s = { ...session(), language: "es-ES" };
    expect(codes(checkIntendedSession(s, options))).toContain("wrong_language");
  });

  it("rejects content served in the wrong language", () => {
    const rows = contentRows();
    rows[1].language = "es";
    expect(codes(checkContentAlignment(session(), steps(), rows))).toContain("language_mismatch");
  });
});

describe("voiceSessionChecks — skipped and technical failure", () => {
  it("rejects a skipped detail", () => {
    // The hole review found: rejecting only pending_review let this through.
    const d = details();
    d[1].status = "skipped";
    expect(codes(checkDetailsConfirmed(steps(), d))).toContain("status_skipped");
  });

  it("rejects a technical_failure detail and reports its reason", () => {
    const d = details();
    d[0].status = "technical_failure";
    d[0].failure_reason = "transcript_unreliable";
    const found = checkDetailsConfirmed(steps(), d) as Finding[];
    expect(codes(found)).toContain("status_technical_failure");
    expect(found.find((f) => f.code === "status_technical_failure")?.message).toContain("transcript_unreliable");
  });

  it("rejects a pending_review detail", () => {
    const d = details();
    d[2].status = "pending_review";
    expect(codes(checkDetailsConfirmed(steps(), d))).toContain("status_pending_review");
  });

  it("rejects a session where EVERY detail is skipped", () => {
    // 26 skipped/technical_failure rows exist in the database today, so this
    // is not hypothetical.
    const d = details().map((x) => ({ ...x, status: "skipped" }));
    const found = codes(checkDetailsConfirmed(steps(), d));
    expect(found.filter((c) => c === "status_skipped")).toHaveLength(4);
  });

  it("flags a status outside the known set rather than passing it", () => {
    const d = details();
    d[0].status = "quarantined";
    const found = checkDetailsConfirmed(steps(), d) as Finding[];
    expect(codes(found)).toContain("status_unknown");
    expect(found[0].message).toContain("not in the known set");
  });

  it("rejects a step with no detail at all", () => {
    expect(codes(checkDetailsConfirmed(steps(), details().slice(1)))).toContain("step_unscored");
  });

  it("rejects a non-voice response mode", () => {
    const d = details();
    d[0].response_mode = "touch";
    expect(codes(checkDetailsConfirmed(steps(), d))).toContain("not_voice_response");
  });

  it("rejects points above max_points", () => {
    const d = details();
    d[0].points = 2;
    expect(codes(checkDetailsConfirmed(steps(), d))).toContain("malformed_points");
  });
});

describe("voiceSessionChecks — wrong content", () => {
  it("rejects a step serving content the plan does not name", () => {
    const st = steps();
    st[2].content_item_id = "not-in-plan";
    expect(codes(checkStepPlan(session(), st, options))).toContain("wrong_content");
  });

  it("rejects a reordering that a set comparison would miss", () => {
    const st = steps();
    const a = st[0].content_item_id;
    st[0].content_item_id = st[1].content_item_id;
    st[1].content_item_id = a;
    expect(codes(checkStepPlan(session(), st, options))).toContain("wrong_content");
  });

  it("rejects a missing plan", () => {
    const s = session();
    delete (s.metadata as Record<string, unknown>).voice_content_ids;
    expect(codes(checkStepPlan(s, steps(), options))).toEqual(["no_plan"]);
  });

  it("rejects three steps against a four-slot plan", () => {
    expect(codes(checkStepPlan(session(), steps().slice(0, 3), options))).toContain("step_count_mismatch");
  });

  it("rejects an incomplete step", () => {
    const st = steps();
    st[3].completed = false;
    expect(codes(checkStepPlan(session(), st, options))).toContain("step_not_completed");
  });

  it("rejects inactive content", () => {
    const rows = contentRows();
    rows[0].is_active = false;
    expect(codes(checkContentAlignment(session(), steps(), rows))).toContain("content_inactive");
  });

  it("rejects content belonging to another activity", () => {
    const rows = contentRows();
    rows[1].activity_key = "opposites";
    expect(codes(checkContentAlignment(session(), steps(), rows))).toContain("activity_mismatch");
  });

  it("rejects a level mismatch", () => {
    const rows = contentRows();
    rows[1].level = 3;
    expect(codes(checkContentAlignment(session(), steps(), rows))).toContain("level_mismatch");
  });

  it("rejects a row the Voice reader would refuse", () => {
    // Pointer says level 1, editorial says 2: ACTIVE_VOICE_QUESTION_SQL joins
    // on engine_level = level, so the reader would never serve it.
    const rows = contentRows();
    rows[2].editorial_engine_level = 2;
    expect(codes(checkContentAlignment(session(), steps(), rows))).toContain("not_reader_eligible");
  });

  it("rejects a voice pointer whose editorial row is missing", () => {
    // The dangling-pointer hazard: listContentItems selects it, the Voice
    // reader refuses it, and the member gets a broken session.
    const rows = contentRows();
    rows[1].editorial_engine_level = null;
    expect(codes(checkContentAlignment(session(), steps(), rows))).toContain("no_editorial_source");
  });

  it("does not flag touch content for having no editorial row", () => {
    // Touch banks legitimately have none, so the check is scoped to pointers.
    const rows = contentRows().map((r) => ({ ...r, is_voice_pointer: false, editorial_engine_level: null }));
    expect(codes(checkContentAlignment(session(), steps(), rows))).not.toContain("no_editorial_source");
  });

  it("rejects a content id with no content row", () => {
    expect(codes(checkContentAlignment(session(), steps(), contentRows().slice(1)))).toContain("content_missing");
  });
});

describe("voiceSessionChecks — incomplete session", () => {
  it("rejects a session with no completed_at", () => {
    expect(codes(checkCompleted({ ...session(), completed_at: null }))).toContain("not_completed");
  });

  it("rejects an abandoned session", () => {
    expect(codes(checkCompleted({ ...session(), abandoned: true }))).toContain("abandoned");
  });
});

describe("voiceSessionChecks — leak detection", () => {
  it("passes the shape the voice path really stores", () => {
    expect(checkNoLeaks(session(), steps())).toEqual([]);
    expect(isClean({ voice_details: [] })).toBe(true);
  });

  it.each([
    ["transcript", { voice_details: [], transcript: "sieben" }],
    ["answer", { voice_details: [], answer: 7 }],
    ["audio_url", { voice_details: [], audio_url: "https://example/x.wav" }],
    ["heard", { voice_details: [], heard: "siete" }],
    ["said", { voice_details: [], said: "melon" }],
    ["utterance", { voice_details: [], utterance: "drei" }],
    ["spoken_text", { voice_details: [], spoken_text: "tres" }],
  ])("catches %s in raw_response", (_label, payload) => {
    const st = steps();
    st[0].raw_response = payload as never;
    expect(codes(checkNoLeaks(session(), st))).toContain("raw_response_leak");
  });

  it("catches a leak inside a permitted container", () => {
    const st = steps();
    st[0].raw_response = {
      voice_details: [
        { detail_key: "answer", status: "confirmed", points: 1, max_points: 1, raw_answer: "sieben" },
      ],
    } as never;
    expect(unexpectedKeys(st[0].raw_response)).toContain("voice_details[0].raw_answer");
  });

  it("catches a suspicious key in session metadata", () => {
    const s = session();
    (s.metadata as Record<string, unknown>).transcript = "drei";
    expect(codes(checkNoLeaks(s, steps()))).toContain("metadata_suspicious_key");
  });

  it("does not quietly widen its allowed sets", () => {
    expect([...ALLOWED_RAW_KEYS].sort()).toEqual(["voice_details"]);
    expect([...ALLOWED_DETAIL_KEYS].sort()).toEqual(["detail_key", "max_points", "points", "status"]);
    expect(CONFIRMED).toBe("confirmed");
    expect([...KNOWN_STATUSES].sort()).toEqual([
      "confirmed",
      "pending_review",
      "skipped",
      "technical_failure",
    ]);
  });
});

// --------------------------------------------------------------------------
// The Voice-reader contract: thirteen conjuncts, not one.
// --------------------------------------------------------------------------

const readerRow = (overrides: Record<string, unknown> = {}) => ({
  content_item_id: "c0",
  scorer_key: "spoken_count",
  scorer_version: 2,
  max_points: 1,
  editorial_found: true,
  activity_matches: true,
  version_matches: true,
  level_matches: true,
  activity_row_found: true,
  content_active: true,
  activity_active: true,
  activity_voice_capable: true,
  activity_no_screen: true,
  delivery_mode_voice: true,
  locale_matches: true,
  language_matches: true,
  scorer_gate_ok: true,
  ...overrides,
});

const oneStep = [{ step_index: 0, activity_key: "target_count", content_item_id: "c0" }];

describe("voiceSessionChecks — Voice-reader contract", () => {
  it("passes a row that satisfies every conjunct", () => {
    expect(checkReaderContract(oneStep, [readerRow()])).toEqual([]);
  });

  // Each conjunct must be able to fail on its own. Checking only engine_level,
  // as the first version did, passed rows the reader refuses for eight other
  // reasons.
  it.each(READER_CONJUNCTS as [string, string, string][])(
    "fails when %s is false",
    (field, code) => {
      const found = checkReaderContract(oneStep, [readerRow({ [field]: false })]) as Finding[];
      expect(codes(found)).toContain(code);
    },
  );

  it("treats a null conjunct as a failure, because a null means no joined row", () => {
    expect(codes(checkReaderContract(oneStep, [readerRow({ version_matches: null })]))).toContain(
      "reader_version_mismatch",
    );
  });

  it("reports the scorer triple when a conjunct fails, so the cause is visible", () => {
    const found = checkReaderContract(oneStep, [
      readerRow({ scorer_gate_ok: false, scorer_key: "accepted_phrase", scorer_version: 2, max_points: 3 }),
    ]) as Finding[];
    expect(found[0].message).toContain("accepted_phrase");
    expect(found[0].message).toContain("max 3");
  });

  it("fails when no contract row was evaluated at all", () => {
    expect(codes(checkReaderContract(oneStep, []))).toContain("reader_contract_unevaluated");
  });

  it("covers all thirteen conjuncts", () => {
    expect(READER_CONJUNCTS).toHaveLength(13);
  });
});

// --------------------------------------------------------------------------
// Caregiver HTTP, mocked. JSON only, never substring matching.
// --------------------------------------------------------------------------

const OVERVIEW_OK = {
  total: { sessions: 1, activeDays: 1, minutes: 7, voice: 1, completed: 1 },
  areas: [
    { area: "memory", activities: [{ key: "reverse_digits" }, { key: "immediate_story_recall" }] },
    { area: "focus", activities: [{ key: "target_count" }] },
    { area: "logic", activities: [{ key: "spoken_riddles" }] },
  ],
};

const FOUR = ["reverse_digits", "target_count", "immediate_story_recall", "spoken_riddles"];

const DAY_OK = {
  date: "2026-12-11",
  tz: "UTC",
  sessions: [
    {
      id: "s1",
      mode: "voice",
      finished: true,
      synthetic: true,
      activities: FOUR.map((key) => ({ key, done: true })),
    },
  ],
};

const res = (status: number, body: unknown, contentType = "application/json") => ({
  status,
  contentType,
  bodyText: typeof body === "string" ? body : JSON.stringify(body),
});

describe("voiceSessionChecks — caregiver base URL", () => {
  it("requires https for a non-local host", () => {
    expect(codes(checkCaregiverBaseUrl("http://vyva.example.com"))).toEqual(["caregiver_base_url_insecure"]);
  });

  it("allows http on localhost", () => {
    expect(checkCaregiverBaseUrl("http://localhost:3001")).toEqual([]);
    expect(checkCaregiverBaseUrl("http://127.0.0.1:3001")).toEqual([]);
  });

  it("allows https", () => {
    expect(checkCaregiverBaseUrl("https://vyva.example.com")).toEqual([]);
  });

  it("rejects a non-URL", () => {
    expect(codes(checkCaregiverBaseUrl("not a url"))).toEqual(["caregiver_base_url_invalid"]);
  });
});

describe("voiceSessionChecks — caregiver response handling", () => {
  it("accepts a 200 JSON object", () => {
    const { findings, body } = checkCaregiverResponse("day", res(200, DAY_OK));
    expect(findings).toEqual([]);
    expect(body.sessions).toHaveLength(1);
  });

  it("fails 401 as unauthorized", () => {
    expect(codes(checkCaregiverResponse("overview", res(401, { error: "no" })).findings)).toEqual([
      "caregiver_overview_unauthorized",
    ]);
  });

  it("fails 403 as unauthorized", () => {
    expect(codes(checkCaregiverResponse("overview", res(403, { error: "no" })).findings)).toEqual([
      "caregiver_overview_unauthorized",
    ]);
  });

  it("fails a 500", () => {
    expect(codes(checkCaregiverResponse("day", res(500, { error: "boom" })).findings)).toEqual([
      "caregiver_day_http_500",
    ]);
  });

  it("fails an HTML page served with 200", () => {
    // A login redirect or an error page must never read as a pass.
    const { findings } = checkCaregiverResponse("day", res(200, "<!doctype html><title>Login</title>", "text/html"));
    expect(codes(findings)).toEqual(["caregiver_day_not_json"]);
  });

  it("fails malformed JSON", () => {
    const { findings } = checkCaregiverResponse("day", res(200, '{"sessions":[', "application/json"));
    expect(codes(findings)).toEqual(["caregiver_day_malformed"]);
  });

  it("fails a JSON array or scalar body", () => {
    expect(codes(checkCaregiverResponse("day", res(200, [1, 2])).findings)).toEqual(["caregiver_day_not_object"]);
    expect(codes(checkCaregiverResponse("day", res(200, 7)).findings)).toEqual(["caregiver_day_not_object"]);
  });
});

describe("voiceSessionChecks — caregiver overview content", () => {
  it("passes an overview reflecting a completed voice session", () => {
    expect(checkCaregiverOverview(OVERVIEW_OK, { expectedActivities: FOUR })).toEqual([]);
  });

  it("fails when no voice session is counted", () => {
    const b = { ...OVERVIEW_OK, total: { ...OVERVIEW_OK.total, voice: 0 } };
    expect(codes(checkCaregiverOverview(b, { expectedActivities: FOUR }))).toContain("caregiver_overview_no_voice");
  });

  it("fails when nothing is counted as completed", () => {
    const b = { ...OVERVIEW_OK, total: { ...OVERVIEW_OK.total, completed: 0 } };
    expect(codes(checkCaregiverOverview(b, { expectedActivities: FOUR }))).toContain("caregiver_overview_no_completed");
  });

  it("fails when an expected activity is absent from the areas", () => {
    const b = { ...OVERVIEW_OK, areas: [{ area: "memory", activities: [{ key: "reverse_digits" }] }] };
    expect(codes(checkCaregiverOverview(b, { expectedActivities: FOUR }))).toContain(
      "caregiver_overview_activity_absent",
    );
  });

  it("fails an overview with no total", () => {
    expect(codes(checkCaregiverOverview({}, {}))).toEqual(["caregiver_overview_no_total"]);
  });
});

describe("voiceSessionChecks — caregiver day content", () => {
  it("passes the exact session, voice, finished, four activities", () => {
    expect(checkCaregiverDay(DAY_OK, { sessionId: "s1", expectedActivities: FOUR, date: "2026-12-11" })).toEqual([]);
  });

  it("fails on an unrelated session id, even though the payload is well formed", () => {
    // The old substring approach would have passed if the id appeared anywhere.
    expect(codes(checkCaregiverDay(DAY_OK, { sessionId: "other", expectedActivities: FOUR }))).toContain(
      "caregiver_day_session_absent",
    );
  });

  it("fails when the session is absent from an empty day", () => {
    expect(codes(checkCaregiverDay({ date: "2026-12-11", sessions: [] }, { sessionId: "s1" }))).toContain(
      "caregiver_day_session_absent",
    );
  });

  it("fails a screen-mode session", () => {
    const b = { ...DAY_OK, sessions: [{ ...DAY_OK.sessions[0], mode: "screen" }] };
    expect(codes(checkCaregiverDay(b, { sessionId: "s1", expectedActivities: FOUR }))).toContain(
      "caregiver_day_wrong_mode",
    );
  });

  it("fails an unfinished session", () => {
    const b = { ...DAY_OK, sessions: [{ ...DAY_OK.sessions[0], finished: false }] };
    expect(codes(checkCaregiverDay(b, { sessionId: "s1", expectedActivities: FOUR }))).toContain(
      "caregiver_day_not_finished",
    );
  });

  it("fails when an expected activity is missing", () => {
    const b = {
      ...DAY_OK,
      sessions: [{ ...DAY_OK.sessions[0], activities: FOUR.slice(0, 3).map((key) => ({ key })) }],
    };
    const found = codes(checkCaregiverDay(b, { sessionId: "s1", expectedActivities: FOUR }));
    expect(found).toContain("caregiver_day_activity_absent");
    expect(found).toContain("caregiver_day_activity_count");
  });

  it("fails a day view for the wrong date", () => {
    expect(codes(checkCaregiverDay(DAY_OK, { sessionId: "s1", date: "2026-12-10" }))).toContain(
      "caregiver_day_wrong_date",
    );
  });

  it("fails a body with no sessions array", () => {
    expect(codes(checkCaregiverDay({ date: "x" }, { sessionId: "s1" }))).toEqual(["caregiver_day_no_sessions"]);
  });
});
