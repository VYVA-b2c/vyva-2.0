import { describe, expect, it } from "vitest";

import {
  ALLOWED_DETAIL_KEYS,
  ALLOWED_RAW_KEYS,
  CONFIRMED,
  KNOWN_STATUSES,
  checkCompleted,
  checkContentAlignment,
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

const options = { expectedProgramKey: "voice_practice_de_v1", expectedLanguage: "de", expectedStepCount: 4 };

const clean = () => ({ session: session(), steps: steps(), details: details(), contentRows: contentRows(), options });

describe("voiceSessionChecks — the clean case", () => {
  it("passes a correct German session", () => {
    expect(runChecks(clean())).toEqual([]);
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
