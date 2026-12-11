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
    ...checkReaderContract(steps, options.readerRows ?? []),
    ...checkNoLeaks(session, steps),
  ];
}

// ---------------------------------------------------------------------------
// 8. The real Voice-reader contract
// ---------------------------------------------------------------------------

/**
 * ACTIVE_VOICE_QUESTION_SQL is thirteen conjuncts, not one. Re-implementing
 * them in JavaScript would drift from the query the runtime actually uses, so
 * the script evaluates each conjunct IN SQL against the served rows and this
 * turns the resulting booleans into findings that name the conjunct that
 * failed. The list is ordered the way the query reads.
 *
 * Checking only engine_level, as the first version did, would pass a row the
 * reader refuses for its version, its locale, its delivery mode, its activity
 * flags or its scorer.
 */
export const READER_CONJUNCTS = Object.freeze([
  ["editorial_found", "reader_no_editorial_row", "no editorial row for the pointer's editorial_item_id"],
  ["activity_matches", "reader_activity_mismatch", "editorial activity_key differs from the pointer's"],
  ["version_matches", "reader_version_mismatch", "editorial version differs from the pointer's content_version"],
  ["level_matches", "reader_level_mismatch", "editorial engine_level differs from the pointer's level"],
  ["activity_row_found", "reader_no_activity_row", "no bc_activities row for the activity key"],
  ["content_active", "reader_content_inactive", "content item is not active"],
  ["activity_active", "reader_activity_inactive", "activity is not active"],
  ["activity_voice_capable", "reader_activity_not_voice_capable", "activity is not voice_capable"],
  ["activity_no_screen", "reader_activity_needs_screen", "activity needs_screen is true"],
  ["delivery_mode_voice", "reader_delivery_mode_not_voice", "editorial delivery_mode is not 'voice'"],
  ["locale_matches", "reader_locale_mismatch", "editorial locale does not equal the session locale"],
  ["language_matches", "reader_language_mismatch", "pointer language is neither the session locale nor its prefix"],
  ["scorer_gate_ok", "reader_scorer_gate_failed", "scorer_key/scorer_version/max_points fail the reader's scorer gate"],
]);

/**
 * `rows` carry one boolean per conjunct per content_item_id, computed by the
 * script's SQL. A false or null fails, and null is treated as a failure
 * because a null conjunct means a join produced no row.
 */
export function checkReaderContract(steps, rows) {
  const out = [];
  const byId = new Map(rows.map((r) => [r.content_item_id, r]));

  for (const step of steps) {
    const row = byId.get(step.content_item_id);
    if (!row) {
      out.push(
        finding(
          "reader_contract_unevaluated",
          `step ${step.step_index}: no reader-contract row for ${step.content_item_id ?? "null"}`,
        ),
      );
      continue;
    }
    for (const [field, code, message] of READER_CONJUNCTS) {
      if (row[field] !== true) {
        out.push(
          finding(
            code,
            `step ${step.step_index} (${step.activity_key}): ${message}${row.scorer_key ? ` [scorer ${row.scorer_key} v${row.scorer_version} max ${row.max_points}]` : ""}`,
          ),
        );
      }
    }
  }

  return out;
}

// ---------------------------------------------------------------------------
// 9. Caregiver responses, over parsed JSON
// ---------------------------------------------------------------------------

/**
 * Requires HTTPS for anything that is not plainly local. A caregiver token
 * must never cross a plaintext hop.
 */
export function checkCaregiverBaseUrl(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return [finding("caregiver_base_url_invalid", `caregiver base URL is not a URL: ${raw}`)];
  }
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
  if (url.protocol !== "https:" && !local) {
    return [
      finding(
        "caregiver_base_url_insecure",
        `caregiver base URL must be https for a non-local host (got ${url.protocol}//${url.hostname})`,
      ),
    ];
  }
  return [];
}

/**
 * Turns a fetch result into findings. Substring matching is never used: the
 * body is parsed, and an HTML error page or a truncated response fails as
 * malformed rather than being scanned for an id that might appear anywhere.
 */
export function checkCaregiverResponse(label, { status, contentType, bodyText }) {
  const out = [];
  if (status === 401 || status === 403) {
    out.push(finding(`caregiver_${label}_unauthorized`, `${label} returned ${status}; the caregiver is not authorized for this profile`));
    return { findings: out, body: null };
  }
  if (status < 200 || status >= 300) {
    out.push(finding(`caregiver_${label}_http_${status}`, `${label} returned ${status}`));
    return { findings: out, body: null };
  }
  if (contentType && !/application\/json/i.test(contentType)) {
    out.push(
      finding(
        `caregiver_${label}_not_json`,
        `${label} returned content-type ${contentType}, expected application/json (an HTML error page is not a pass)`,
      ),
    );
    return { findings: out, body: null };
  }
  let body;
  try {
    body = JSON.parse(bodyText);
  } catch (error) {
    out.push(
      finding(
        `caregiver_${label}_malformed`,
        `${label} body is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
      ),
    );
    return { findings: out, body: null };
  }
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    out.push(finding(`caregiver_${label}_not_object`, `${label} body is not a JSON object`));
    return { findings: out, body: null };
  }
  return { findings: out, body };
}

/**
 * The overview must succeed and reflect the completed Voice activity. Fields
 * come from buildFamilyOverview: total.voice, total.completed and
 * areas[].activities[].key.
 */
export function checkCaregiverOverview(body, { expectedActivities = [] } = {}) {
  const out = [];
  const total = body?.total;
  if (!total || typeof total !== "object") {
    out.push(finding("caregiver_overview_no_total", "overview has no total object"));
    return out;
  }
  if (!(Number(total.voice) >= 1)) {
    out.push(finding("caregiver_overview_no_voice", `overview total.voice is ${JSON.stringify(total.voice)}, expected at least 1`));
  }
  if (!(Number(total.completed) >= 1)) {
    out.push(finding("caregiver_overview_no_completed", `overview total.completed is ${JSON.stringify(total.completed)}, expected at least 1`));
  }
  const seen = new Set();
  for (const area of Array.isArray(body?.areas) ? body.areas : []) {
    for (const a of Array.isArray(area?.activities) ? area.activities : []) {
      if (typeof a?.key === "string") seen.add(a.key);
    }
  }
  for (const key of expectedActivities) {
    if (!seen.has(key)) {
      out.push(finding("caregiver_overview_activity_absent", `overview areas do not report ${key}`));
    }
  }
  return out;
}

/**
 * The day view must contain the exact session, in voice mode, finished, with
 * the four expected activities. Fields come from buildFamilyDay.
 */
export function checkCaregiverDay(body, { sessionId, expectedActivities = [], date = null } = {}) {
  const out = [];
  if (date && body?.date !== date) {
    out.push(finding("caregiver_day_wrong_date", `day view is for ${JSON.stringify(body?.date)}, expected ${date}`));
  }
  const sessions = Array.isArray(body?.sessions) ? body.sessions : null;
  if (!sessions) {
    out.push(finding("caregiver_day_no_sessions", "day view has no sessions array"));
    return out;
  }
  // Exact id match on the array entries. An unrelated id elsewhere in the
  // payload must not satisfy this, which is why nothing here looks at strings.
  const entry = sessions.find((s) => s?.id === sessionId);
  if (!entry) {
    out.push(
      finding(
        "caregiver_day_session_absent",
        `day view lists ${sessions.length} session(s), none with id ${sessionId}`,
      ),
    );
    return out;
  }
  if (entry.mode !== "voice") {
    out.push(finding("caregiver_day_wrong_mode", `session reported as mode ${JSON.stringify(entry.mode)}, expected "voice"`));
  }
  if (entry.finished !== true) {
    out.push(finding("caregiver_day_not_finished", `session reported finished=${JSON.stringify(entry.finished)}, expected true`));
  }
  const keys = (Array.isArray(entry.activities) ? entry.activities : [])
    .map((a) => a?.key)
    .filter((k) => typeof k === "string");
  for (const key of expectedActivities) {
    if (!keys.includes(key)) {
      out.push(finding("caregiver_day_activity_absent", `session activities do not include ${key} (found ${keys.join(", ") || "none"})`));
    }
  }
  if (expectedActivities.length && keys.length !== expectedActivities.length) {
    out.push(
      finding(
        "caregiver_day_activity_count",
        `session reports ${keys.length} activities, expected ${expectedActivities.length}`,
      ),
    );
  }
  return out;
}
