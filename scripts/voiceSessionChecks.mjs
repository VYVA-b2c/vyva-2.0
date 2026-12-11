/**
 * Pure half of `verify-voice-session.mjs`: every judgement the verifier makes,
 * as functions over rows, so each can be broken on purpose in a test.
 *
 * The script is the database and HTTP half. Same split as `bcContentDrift.mjs`.
 *
 * WHY THIS FILE EXISTS AT ALL
 *
 * The first version of the verifier made its judgements inline against live
 * rows, which meant its negative paths could never be tested: there was no
 * completed session to point it at, let alone a deliberately broken one. So it
 * shipped with a hole that review caught — it rejected `pending_review` and
 * nothing else, while `bc_step_details.status` also takes `skipped` and
 * `technical_failure`. A session whose every detail was skipped would have been
 * certified as good. 26 such rows exist in the database today.
 *
 * A verifier that cannot fail on purpose cannot certify anything. Hence pure
 * functions and fixtures.
 */

// ---------------------------------------------------------------------------
// Leak detection
// ---------------------------------------------------------------------------

/** Keys allowed at the top level of a step's raw_response. */
export const ALLOWED_RAW_KEYS = Object.freeze(new Set(["voice_details"]));

/** Keys allowed on each entry inside voice_details. */
export const ALLOWED_DETAIL_KEYS = Object.freeze(
  new Set(["detail_key", "status", "points", "max_points"]),
);

/**
 * Returns the dotted paths of every key that is not expected.
 *
 * A WHITELIST, walked at every depth. A blacklist of "transcript" passes a
 * field named heard, said, utterance or spoken_text, and the whole risk is a
 * field nobody thought to name. It descends through permitted containers too,
 * because voice_details is allowed while a raw_answer inside it is not.
 */
export function unexpectedKeys(value, path = "", allowedTop = ALLOWED_RAW_KEYS) {
  const bad = [];
  if (value === null || value === undefined || typeof value !== "object") return bad;

  if (Array.isArray(value)) {
    value.forEach((entry, i) => bad.push(...unexpectedKeys(entry, `${path}[${i}]`, null)));
    return bad;
  }

  for (const [key, child] of Object.entries(value)) {
    const here = path ? `${path}.${key}` : key;
    const allowed = allowedTop ?? ALLOWED_DETAIL_KEYS;
    if (!allowed.has(key)) bad.push(here);
    bad.push(...unexpectedKeys(child, here, key === "voice_details" ? null : allowedTop ?? null));
  }

  return bad;
}

export function isClean(value, allowedTop = ALLOWED_RAW_KEYS) {
  return unexpectedKeys(value, "", allowedTop).length === 0;
}

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

/**
 * Three naming schemes meet in this verifier and comparing literally fails a
 * correct session: `bc_editorial` keys on `locale` with full tags (de-DE),
 * `bc_content_items` keys on `language` with two letters (de), and
 * `bc_sessions.language` holds full tags for almost everything plus a few
 * legacy bare `en` rows. Compare on the two-letter prefix.
 */
export const langPrefix = (value) =>
  String(value ?? "").toLowerCase().split(/[-_]/)[0] || null;

/** The only status that counts as a scored outcome. */
export const CONFIRMED = "confirmed";

/**
 * Every status `bc_step_details.status` is known to take. Listed so a new one
 * appearing in the database shows up as an unknown status rather than being
 * silently treated as acceptable.
 */
export const KNOWN_STATUSES = Object.freeze(
  new Set(["confirmed", "pending_review", "technical_failure", "skipped"]),
);

const finding = (code, message) => ({ code, message });

// ---------------------------------------------------------------------------
// 1. Synthetic member — no override
// ---------------------------------------------------------------------------

/**
 * Requires is_synthetic === true. A dev-synthetic- prefix on the profile id is
 * NOT accepted as a substitute: the column is what the writer sets, the prefix
 * is a naming convention, and a convention is not a guarantee. There is no
 * override flag, by design.
 */
export function checkSynthetic(session) {
  if (session?.is_synthetic === true) return [];
  return [
    finding(
      "not_synthetic",
      `session profile is not synthetic: is_synthetic=${JSON.stringify(session?.is_synthetic)}, profile_id=${session?.profile_id ?? "null"}`,
    ),
  ];
}

// ---------------------------------------------------------------------------
// 2. The intended Voice programme session
// ---------------------------------------------------------------------------

/**
 * Requires the session to be the Voice-API programme session that was asked
 * for, not merely the member's newest row. The selectors come from what
 * voiceSessions.ts actually writes: mode 'voice', metadata.voice_api 'v1' and
 * metadata.program_key.
 */
export function checkIntendedSession(session, { expectedProgramKey, expectedLanguage } = {}) {
  const out = [];
  if (session?.mode !== "voice") {
    out.push(finding("not_voice_mode", `mode is ${session?.mode ?? "null"}, expected voice`));
  }
  const api = session?.metadata?.voice_api;
  if (api !== "v1") {
    out.push(finding("not_voice_api_v1", `metadata.voice_api is ${JSON.stringify(api)}, expected "v1"`));
  }
  const programKey = session?.metadata?.program_key ?? null;
  if (!programKey) {
    out.push(finding("no_program_key", "metadata.program_key is missing"));
  } else if (expectedProgramKey && programKey !== expectedProgramKey) {
    out.push(
      finding(
        "wrong_programme",
        `session ran ${programKey}, expected ${expectedProgramKey}`,
      ),
    );
  }
  if (expectedLanguage && langPrefix(session?.language) !== langPrefix(expectedLanguage)) {
    out.push(
      finding(
        "wrong_language",
        `session language is ${session?.language ?? "null"}, expected ${expectedLanguage}`,
      ),
    );
  }
  return out;
}

// ---------------------------------------------------------------------------
// 3. Session completed
// ---------------------------------------------------------------------------

export function checkCompleted(session) {
  const out = [];
  if (!session?.completed_at) out.push(finding("not_completed", "completed_at is null"));
  if (session?.abandoned === true) out.push(finding("abandoned", "session is marked abandoned"));
  return out;
}

// ---------------------------------------------------------------------------
// 4. Ordered step content against the session's own plan
// ---------------------------------------------------------------------------

/**
 * `metadata.voice_content_ids` is the ordered plan the server minted when the
 * session started, and `voiceSessions.ts` refuses a step whose content_item_id
 * does not match `planIds(s)[index]`. So the plan is the authority: comparing
 * the steps to it catches a step serving content the session never planned,
 * and catches a reordering that a set comparison would miss.
 */
export function checkStepPlan(session, steps, { expectedStepCount = 4 } = {}) {
  const out = [];
  const plan = session?.metadata?.voice_content_ids;

  if (!Array.isArray(plan) || plan.length === 0) {
    out.push(finding("no_plan", "metadata.voice_content_ids is missing or empty"));
    return out;
  }
  if (plan.length !== expectedStepCount) {
    out.push(
      finding(
        "plan_wrong_length",
        `plan holds ${plan.length} content ids, expected ${expectedStepCount}`,
      ),
    );
  }
  if (steps.length !== plan.length) {
    out.push(
      finding(
        "step_count_mismatch",
        `${steps.length} step(s) served against a plan of ${plan.length}`,
      ),
    );
  }

  const ordered = [...steps].sort((a, b) => a.step_index - b.step_index);
  ordered.forEach((step, i) => {
    if (step.step_index !== i) {
      out.push(finding("step_index_gap", `step at position ${i} has step_index ${step.step_index}`));
    }
    if (!step.completed) {
      out.push(finding("step_not_completed", `step ${step.step_index} (${step.activity_key}) is not completed`));
    }
    const planned = plan[i] ?? null;
    if (planned === null) return;
    if (step.content_item_id !== planned) {
      out.push(
        finding(
          "wrong_content",
          `step ${step.step_index} served ${step.content_item_id ?? "null"} but the plan says ${planned}`,
        ),
      );
    }
  });

  return out;
}

// ---------------------------------------------------------------------------
// 5. Every detail confirmed
// ---------------------------------------------------------------------------

/**
 * Requires status === 'confirmed' on every detail. Rejecting only
 * 'pending_review' was the hole review found: 'skipped' and 'technical_failure'
 * are also real values, and a session of nothing but skipped details is not a
 * passing session.
 */
export function checkDetailsConfirmed(steps, details) {
  const out = [];
  if (details.length === 0) {
    out.push(finding("no_details", "no scoring details recorded"));
    return out;
  }

  const byStep = new Set(details.map((d) => d.step_index));
  for (const step of steps) {
    if (!byStep.has(step.step_index)) {
      out.push(finding("step_unscored", `step ${step.step_index} (${step.activity_key}) has no scoring detail`));
    }
  }

  for (const d of details) {
    if (d.status !== CONFIRMED) {
      const known = KNOWN_STATUSES.has(d.status);
      out.push(
        finding(
          known ? `status_${d.status}` : "status_unknown",
          `step ${d.step_index} ${d.activity_key}/${d.detail_key} is ${d.status}${d.failure_reason ? ` (${d.failure_reason})` : ""}${known ? "" : " — status not in the known set"}`,
        ),
      );
    }
    if (d.response_mode !== "voice") {
      out.push(
        finding("not_voice_response", `step ${d.step_index} ${d.detail_key} response_mode is ${d.response_mode ?? "null"}`),
      );
    }
    if (d.points === null || d.max_points === null || Number(d.points) > Number(d.max_points)) {
      out.push(
        finding("malformed_points", `step ${d.step_index} ${d.detail_key} has points=${d.points} max_points=${d.max_points}`),
      );
    }
  }

  return out;
}

// ---------------------------------------------------------------------------
// 6. Content / activity / level / language alignment
// ---------------------------------------------------------------------------

/**
 * Each served content row must still be active, must belong to the activity
 * the step claims, must sit at the step's level, must match the session
 * language, and must be the kind of row the Voice reader can serve
 * (engine_level = level on the editorial side).
 *
 * `rows` are joined content rows keyed by content_item_id.
 */
export function checkContentAlignment(session, steps, rows) {
  const out = [];
  const byId = new Map(rows.map((r) => [r.content_item_id, r]));

  for (const step of steps) {
    const row = byId.get(step.content_item_id);
    if (!row) {
      out.push(
        finding("content_missing", `step ${step.step_index} served ${step.content_item_id ?? "null"}, which has no content row`),
      );
      continue;
    }
    if (row.is_active !== true) {
      out.push(finding("content_inactive", `step ${step.step_index} served inactive content ${row.content_item_id}`));
    }
    if (row.activity_key !== step.activity_key) {
      out.push(
        finding(
          "activity_mismatch",
          `step ${step.step_index} claims ${step.activity_key} but its content is ${row.activity_key}`,
        ),
      );
    }
    if (step.level !== null && row.level !== step.level) {
      out.push(
        finding(
          "level_mismatch",
          `step ${step.step_index} is level ${step.level} but its content is level ${row.level}`,
        ),
      );
    }
    // Pointer language is two letters, session language is usually a full tag.
    if (row.language !== null && langPrefix(row.language) !== langPrefix(session?.language)) {
      out.push(
        finding(
          "language_mismatch",
          `step ${step.step_index} served ${row.language} content in a ${session?.language} session`,
        ),
      );
    }
    // A voice step's content must have an editorial source. A pointer whose
    // editorial row is missing is the dangling-pointer hazard: listContentItems
    // will still select it and the Voice reader will then refuse it, which the
    // member experiences as a broken session rather than wrong content.
    // Touch content legitimately has none, which is why this is scoped to
    // rows the caller marked as voice.
    if (row.is_voice_pointer === true && row.editorial_engine_level === null) {
      out.push(
        finding(
          "no_editorial_source",
          `step ${step.step_index} served ${row.content_item_id}, a voice pointer with no editorial row; the Voice reader would refuse it`,
        ),
      );
    }
    // Voice-reader eligibility: the editorial row must agree on the level.
    if (row.editorial_engine_level !== null && row.editorial_engine_level !== undefined
        && row.editorial_engine_level !== row.level) {
      out.push(
        finding(
          "not_reader_eligible",
          `step ${step.step_index}: pointer level ${row.level} but editorial engine_level ${row.editorial_engine_level}; the Voice reader would refuse this row`,
        ),
      );
    }
  }

  return out;
}

// ---------------------------------------------------------------------------
// 7. Nothing sensitive persisted
// ---------------------------------------------------------------------------

export function checkNoLeaks(session, steps) {
  const out = [];
  for (const step of steps) {
    if (step.raw_response === null || step.raw_response === undefined) continue;
    for (const path of unexpectedKeys(step.raw_response, "", ALLOWED_RAW_KEYS)) {
      out.push(
        finding("raw_response_leak", `bc_session_steps[${step.step_index}].raw_response.${path}`),
      );
    }
  }

  // The session's metadata legitimately holds arbitrary keys (program_key,
  // voice_api, voice_content_ids), so this one is a PATTERN check and is
  // weaker than the whitelist above. Labelled rather than dressed up.
  const meta = session?.metadata;
  if (meta && typeof meta === "object") {
    for (const key of Object.keys(meta)) {
      if (/transcript|audio|utterance|speech|heard|recording|said|spoken_text|raw_answer/i.test(key)) {
        out.push(finding("metadata_suspicious_key", `bc_sessions.metadata.${key}`));
      }
    }
  }

  return out;
}

// ---------------------------------------------------------------------------
// Aggregate
// ---------------------------------------------------------------------------

/**
 * Runs every row-level check and returns findings. An empty array means the
 * database outcome is as it should be. Caregiver visibility is NOT decided
 * here, because deciding it honestly needs an authorized HTTP request; the
 * script handles that and labels an SQL-only run as an approximation.
 */
export function runChecks({ session, steps = [], details = [], contentRows = [], options = {} }) {
  return [
    ...checkSynthetic(session),
    ...checkIntendedSession(session, options),
    ...checkCompleted(session),
    ...checkStepPlan(session, steps, options),
    ...checkDetailsConfirmed(steps, details),
    ...checkContentAlignment(session, steps, contentRows),
    ...checkNoLeaks(session, steps),
  ];
}
