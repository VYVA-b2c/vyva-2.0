import { Router } from "express";
import type { Request, Response } from "express";
import { rateLimit } from "express-rate-limit";
import { createHash } from "node:crypto";
import { z } from "zod";
import { pool } from "../db.js";
import type {
  CognitiveAssessmentHistoryItem,
  CognitiveAssessmentHistoryResponse,
  CognitiveAssessmentReport,
  CognitiveAssessmentTaskSummary,
} from "../../shared/cognitiveAssessmentReport.js";
import type {
  CognitiveAssessmentProgramEnrollment,
  CognitiveAssessmentProgramFrequency,
  CognitiveAssessmentProgramJoinResponse,
  CognitiveAssessmentProgramReminderStatus,
  CognitiveAssessmentProgramSessionSummary,
  CognitiveAssessmentProgramStatusResponse,
} from "../../shared/cognitiveAssessmentProgram.js";
import {
  buildCognitiveAssessmentTrendPayload,
  type CognitiveTrendResponseRow,
} from "../lib/cognitiveAssessmentTrends.js";
import {
  computeNextAssessmentRunAt,
  scheduledInteractionDaysOfWeek,
  scheduledInteractionFrequencyType,
} from "../lib/cognitiveAssessmentProgram.js";
import { markCognitiveAssessmentReminderCompleted } from "../services/cognitiveAssessmentReminders.js";
import { redactRunnerTaskContent } from "../../shared/cognitiveAssessmentRedaction.js";
import {
  cognitiveReadinessBlockersForLanguage,
  loadCognitiveAssessmentReadiness,
} from "../lib/cognitiveAssessmentReadiness.js";
import {
  COGNITIVE_ASSESSMENT_LANGUAGES,
  type CognitiveAssessmentAbandonSessionResponse,
  type CognitiveAssessmentCompleteSessionResponse,
  type CognitiveAssessmentDigitSpanAnswerResponse,
  type CognitiveAssessmentDigitSpanCurrentResponse,
  type CognitiveAssessmentDigitSpanSummary,
  type CognitiveAssessmentLanguage,
  type CognitiveAssessmentLoadSessionResponse,
  type CognitiveAssessmentRunnerSession,
  type CognitiveAssessmentRunnerTask,
  type CognitiveAssessmentSaveResponseResponse,
  type CognitiveAssessmentStartSessionResponse,
} from "../../shared/cognitiveAssessmentRunner.js";
import {
  buildScoredResponseData,
  COGNITIVE_SCORING_VERSION,
  scoreCognitiveTask,
  type CognitiveScoringContext,
} from "../../shared/cognitiveAssessmentScoring.js";
import {
  digitSpanMaximums,
  inspectDigitSpanProgress,
  scoreDigitSpanAnswer,
  type StoredDigitSpanTrial,
} from "../lib/cognitiveAssessmentDigitSpan.js";

type SessionRow = {
  id: string;
  started_at: Date | string | null;
  completed_at: Date | string | null;
  input_mode: string;
  language: string;
};

type ResponseRow = {
  id: string;
  task_definition_id: string;
  completed_at: Date | string | null;
  response_data: unknown;
  domain: string | null;
  task_type: string | null;
  display_order: number | null;
};

type TaskDefinitionRow = {
  id: string;
  display_order: number;
  domain: string;
  task_type: string;
  content_source: "item_bank" | "rotation" | "static";
  expected_duration_sec: number;
  content_static: unknown;
  scoring_config: unknown;
};

type ItemBankRow = {
  id: string;
  task_definition_id: string;
  content: unknown;
  difficulty_tier: number;
};

type RotationFormRow = {
  id: string;
  task_definition_id: string;
  form_number: number;
  content: unknown;
};

type SessionWithResponseCountRow = SessionRow & { response_count: string };
type HistoryResponseRow = ResponseRow & { session_id: string };
type ProgramEnrollmentRow = {
  user_id: string;
  status: "active" | "paused" | "cancelled";
  start_date: Date | string;
  frequency: string;
  reminder_time: string;
  timezone: string;
  scheduled_interaction_id: string | null;
  joined_at: Date | string | null;
  updated_at: Date | string | null;
  next_run_at: Date | string | null;
  latest_reminder_at: Date | string | null;
};
type ProgramSessionRow = {
  id: string;
  started_at: Date | string | null;
  completed_at: Date | string | null;
  response_count: number | string;
};
type CountRow = { count: number | string };
type Queryable = {
  query<T = unknown>(sql: string, params?: unknown[]): Promise<{ rows: T[]; rowCount?: number | null }>;
};

const router = Router();
const cognitiveAssessmentWriteLimiter = rateLimit({
  windowMs: 60_000,
  limit: 60,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id ?? "unauthenticated",
  message: { error: "Too many assessment requests. Try again shortly." },
});

function routeParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

const ASSESSMENT_TASK_TOTAL = 12;
const languageSchema = z.enum(COGNITIVE_ASSESSMENT_LANGUAGES);
const startSessionSchema = z.object({
  language: languageSchema.optional(),
  inputMode: z.literal("wizard").optional(),
});
const programFrequencySchema = z.enum(["weekly", "every_2_weeks", "monthly"]);
const joinProgramSchema = z.object({
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  frequency: programFrequencySchema.optional().default("monthly"),
  reminderTime: z.string().regex(/^\d{2}:\d{2}$/),
  timezone: z.string().trim().min(1).max(100),
});
const saveResponseSchema = z.object({
  taskDefinitionId: z.string().min(1),
  responseData: z.record(z.string(), z.unknown()),
  itemBankId: z.string().uuid().nullable().optional(),
  rotationFormId: z.string().uuid().nullable().optional(),
});
const abandonSessionSchema = z.object({
  taskDefinitionId: z.string().min(1).nullable().optional(),
});
const digitSpanAnswerSchema = z.object({
  trialId: z.string().uuid(),
  answer: z.string().max(64),
});

const TASK_LABELS: Record<string, string> = {
  orientation: "Orientation",
  story_recall_immediate: "Story recall",
  fluency_semantic: "Category fluency",
  fluency_phonemic: "Letter fluency",
  digit_span: "Digit span",
  similarities: "Similarities",
  clock_drawing: "Clock drawing",
  story_recall_delayed: "Delayed story recall",
  mood_screen: "Mood check",
  sleep_energy: "Sleep and energy",
  function_iadl: "Daily function",
  subjective_concern: "Memory concern",
};

const DOMAIN_LABELS: Record<string, string> = {
  awareness: "Awareness",
  episodic_memory: "Memory",
  language_executive: "Language",
  executive_language: "Language",
  working_memory: "Attention",
  abstract_reasoning: "Reasoning",
  visuospatial_executive: "Visual thinking",
  mood: "Mood",
  sleep: "Sleep",
  function: "Daily function",
  insight: "Self concern",
};

function normalizeAssessmentLanguage(value: unknown): CognitiveAssessmentLanguage {
  return COGNITIVE_ASSESSMENT_LANGUAGES.includes(value as CognitiveAssessmentLanguage)
    ? value as CognitiveAssessmentLanguage
    : "en";
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function requireMemberId(req: Request, res: Response) {
  const userId = req.user?.id;
  if (!userId) {
    res.status(400).json({ error: "Cognitive Assessment requires an authenticated member account." });
    return null;
  }
  return userId;
}

function iso(value: Date | string | null | undefined) {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function dateOnly(value: Date | string | null | undefined) {
  if (!value) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

function timeOnly(value: string | null | undefined) {
  return String(value ?? "10:00").slice(0, 5);
}

function countNumber(value: number | string | null | undefined) {
  const numeric = Number(value ?? 0);
  return Number.isFinite(numeric) ? numeric : 0;
}

function normalizeProgramFrequency(value: string): CognitiveAssessmentProgramFrequency {
  return value === "weekly" || value === "every_2_weeks" ? value : "monthly";
}

function objectData(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function arrayData(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function stableIndex(length: number, seed: string) {
  if (length <= 0) return -1;
  const hash = createHash("sha256").update(seed).digest("hex");
  return parseInt(hash.slice(0, 8), 16) % length;
}

function stablePick<T>(items: T[], seed: string) {
  const index = stableIndex(items.length, seed);
  return index >= 0 ? items[index] : null;
}

function stableList<T extends { id: string }>(items: T[], seed: string, limit: number) {
  return [...items]
    .sort((left, right) => {
      const leftHash = createHash("sha256").update(`${seed}:${left.id}`).digest("hex");
      const rightHash = createHash("sha256").update(`${seed}:${right.id}`).digest("hex");
      return leftHash.localeCompare(rightHash);
    })
    .slice(0, limit);
}

function localizedStaticContent(contentStatic: unknown, language: CognitiveAssessmentLanguage) {
  const content = objectData(contentStatic);
  const languages = objectData(content.languages);
  const localized = objectData(languages[language] ?? languages.en);
  const withoutLanguages = { ...content };
  delete withoutLanguages.languages;
  return { ...withoutLanguages, ...localized };
}

function currentWeekAndYear(now = new Date()) {
  const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  date.setUTCDate(date.getUTCDate() + 4 - (date.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const week = Math.ceil((((date.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  return { week, year: date.getUTCFullYear() };
}

function numberValue(data: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const value = data[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  }
  return null;
}

function arrayLength(data: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const value = data[key];
    if (Array.isArray(value)) return value.length;
  }
  return null;
}

function scoreLabel(data: Record<string, unknown>) {
  const score = numberValue(data, ["score", "raw_score", "total_score", "correct_count", "sum"]);
  const max = numberValue(data, ["max_score", "maxScore", "possible_score"]);
  if (score === null) return null;
  return max === null ? `${score}` : `${score}/${max}`;
}

function taskScoreLabel(row: ResponseRow) {
  const data = objectData(row.response_data);
  if (row.task_definition_id.includes("story_recall")) return null;
  return scoreLabel(data);
}

function taskDetail(row: ResponseRow) {
  const data = objectData(row.response_data);
  const taskId = row.task_definition_id;

  if (taskId.includes("story_recall")) {
    const scoringMethod = typeof data.scoring_method === "string" ? data.scoring_method : "";
    const units = scoringMethod === "word_count_fallback"
      ? null
      : numberValue(data, ["idea_units_recalled"])
        ?? arrayLength(data, ["recalled_idea_units", "matched_idea_units"]);
    const words = numberValue(data, ["word_count"]);
    if (units !== null) return `${units} ${units === 1 ? "story detail" : "story details"} recalled.`;
    if (words !== null) return `${words} words recalled in free text.`;
    return "Story recall response captured.";
  }

  if (taskId === "orientation") {
    const answered = numberValue(data, ["answered_count", "score"]);
    const max = numberValue(data, ["max_score"]);
    if (answered !== null && max !== null) return `${answered} of ${max} orientation answers saved.`;
    return "Orientation response saved.";
  }

  if (taskId.includes("fluency")) {
    const words = arrayLength(data, ["words", "responses", "valid_responses", "unique_responses"]);
    return words === null ? "Fluency response saved." : `${words} responses saved.`;
  }

  if (taskId === "digit_span") {
    const forward = numberValue(data, ["longest_span_forward", "forward_span"]);
    const backward = numberValue(data, ["longest_span_backward", "backward_span"]);
    if (forward !== null || backward !== null) {
      return [`Forward ${forward ?? "-"}`, `Backward ${backward ?? "-"}`].join("; ");
    }
    return "Digit span response saved.";
  }

  if (taskId === "similarities") {
    const answered = numberValue(data, ["answered_count"]);
    const responses = arrayLength(data, ["responses"]);
    if (answered !== null && responses !== null) return `${answered} of ${responses} answers saved.`;
    return "Similarities response saved.";
  }

  if (taskId === "clock_drawing") {
    const targetTime = data.target_time;
    return typeof targetTime === "string" && targetTime.trim()
      ? `Clock response saved for ${targetTime}.`
      : "Clock response saved.";
  }

  if (["mood_screen", "sleep_energy", "function_iadl", "subjective_concern"].includes(taskId)) {
    const answers = arrayLength(data, ["answers", "responses", "items"]);
    const total = numberValue(data, ["score", "sum", "total_score"]);
    if (answers !== null && total !== null) return `${answers} answers saved; total ${total}.`;
    if (answers !== null) return `${answers} answers saved.`;
    return "Questionnaire response saved.";
  }

  return "Response saved.";
}

function buildTaskSummary(row: ResponseRow): CognitiveAssessmentTaskSummary {
  return {
    taskId: row.task_definition_id,
    label: TASK_LABELS[row.task_definition_id] ?? row.task_definition_id.replace(/_/g, " "),
    domain: DOMAIN_LABELS[row.domain ?? ""] ?? row.domain ?? "Assessment",
    status: row.completed_at ? "completed" : "started",
    detail: taskDetail(row),
    scoreLabel: taskScoreLabel(row),
  };
}

function reportOverview(tasksCompleted: number, totalTasks: number) {
  if (tasksCompleted === 0) {
    return "No completed assessment steps are saved yet.";
  }
  return `${tasksCompleted} of ${totalTasks} assessment steps are saved in the latest Mind & Memory check.`;
}

function buildTrend(latest: CognitiveAssessmentReport | CognitiveAssessmentHistoryItem, previous?: CognitiveAssessmentHistoryItem | null) {
  if (!previous) {
    return "This is the first saved Cognitive Assessment report for this member.";
  }
  const delta = latest.tasksCompleted - previous.tasksCompleted;
  if (delta > 0) return `This check has ${delta} more completed step${delta === 1 ? "" : "s"} than the previous report.`;
  if (delta < 0) return `This check has ${Math.abs(delta)} fewer completed step${delta === -1 ? "" : "s"} than the previous report.`;
  return "Completion is steady compared with the previous saved report.";
}

function historyItem(session: SessionRow, responseCount: number): CognitiveAssessmentHistoryItem {
  return {
    sessionId: session.id,
    completedAt: iso(session.completed_at),
    language: session.language,
    inputMode: session.input_mode,
    tasksCompleted: responseCount,
    totalTasks: ASSESSMENT_TASK_TOTAL,
    overview: reportOverview(responseCount, ASSESSMENT_TASK_TOTAL),
  };
}

function buildReport(session: SessionRow, responses: ResponseRow[], previous?: CognitiveAssessmentHistoryItem | null): CognitiveAssessmentReport {
  const sections = responses.map(buildTaskSummary);
  const tasksCompleted = sections.filter((section) => section.status === "completed").length;
  const report: CognitiveAssessmentReport = {
    sessionId: session.id,
    startedAt: iso(session.started_at),
    completedAt: iso(session.completed_at),
    language: session.language,
    inputMode: session.input_mode,
    tasksCompleted,
    totalTasks: ASSESSMENT_TASK_TOTAL,
    overview: reportOverview(tasksCompleted, ASSESSMENT_TASK_TOTAL),
    trend: "",
    sections,
    recommendations: [
      "Repeat the check under similar conditions so changes over time are easier to compare.",
      "Share meaningful changes with a trusted caregiver or clinician if the member is worried.",
      "Use this together with sleep, mood, medicines, and daily function context rather than as a standalone answer.",
    ],
    disclaimer: "This is a wellness check to help notice changes over time. It does not diagnose a medical condition.",
  };
  report.trend = buildTrend(report, previous);
  return report;
}

async function loadTaskDefinitions() {
  const { rows } = await pool.query<TaskDefinitionRow>(`
    select
      id,
      display_order,
      domain,
      task_type,
      content_source,
      expected_duration_sec,
      content_static,
      scoring_config
    from public.cc_task_definitions
    where is_active = true
      and supports_wizard = true
    order by display_order asc
  `);
  return rows;
}

async function loadSessionForUser(userId: string, sessionId: string) {
  const { rows } = await pool.query<SessionRow>(`
    select
      id::text,
      started_at,
      completed_at,
      input_mode,
      language
    from public.cc_sessions
    where id = $1::uuid
      and user_id = $2
    limit 1
  `, [sessionId, userId]);
  return rows[0] ?? null;
}

/**
 * Clears an abandonment because the member came back.
 *
 * Abandonment is detected from the page hiding or the runner unmounting, and
 * neither is proof that a member gave up: a reload, a backgrounded tab on a
 * phone, or stepping out of the runner and back all hide the page while the
 * member is still working. The runner also restores its session id from
 * `sessionStorage`, which survives a reload, so without this a member who
 * reloads mid-check-in would carry on answering every remaining task and then
 * be refused at `/complete`, which requires `abandoned = false`. Fifteen
 * minutes of work, an error at the end, and no way to finish.
 *
 * So the flag means "they stopped and did not come back", and resuming is what
 * settles that. `abandon_task_id` is cleared with it: after a resume the task
 * worth recording is the one they were on when they stopped for good, not the
 * one they happened to be on during an earlier interruption.
 *
 * Returns the row only when it changed something, so the caller can tell a
 * resume from an ordinary load.
 */
async function reactivateIfAbandoned(userId: string, sessionId: string) {
  const { rows } = await pool.query<{ id: string }>(`
    update public.cc_sessions
    set abandoned = false,
        abandon_task_id = null
    where id = $1::uuid
      and user_id = $2
      and completed_at is null
      and abandoned = true
    returning id::text
  `, [sessionId, userId]);
  return rows[0] ?? null;
}

async function loadCompletedTaskIds(sessionId: string) {
  const { rows } = await pool.query<{ task_definition_id: string }>(`
    select distinct task_definition_id
    from public.cc_task_responses
    where session_id = $1::uuid
      and completed_at is not null
  `, [sessionId]);
  return rows.map((row) => row.task_definition_id);
}

async function loadResponseRefs(sessionId: string) {
  const { rows } = await pool.query<{
    task_definition_id: string;
    item_bank_id: string | null;
    rotation_form_id: string | null;
  }>(`
    select
      task_definition_id,
      item_bank_id::text,
      rotation_form_id::text
    from public.cc_task_responses
    where session_id = $1::uuid
    order by started_at asc
  `, [sessionId]);
  return new Map(rows.map((row) => [row.task_definition_id, row]));
}

async function loadRunnerItemBank(language: CognitiveAssessmentLanguage) {
  const { rows } = await pool.query<ItemBankRow>(`
    select
      id::text,
      task_definition_id,
      content,
      difficulty_tier
    from public.cc_item_bank
    where language = $1
      and is_active = true
      and rejected = false
    order by task_definition_id asc, created_at asc
  `, [language]);
  return rows;
}

async function loadRunnerRotationForms(language: CognitiveAssessmentLanguage) {
  const { rows } = await pool.query<RotationFormRow>(`
    select
      id::text,
      task_definition_id,
      form_number,
      content
    from public.cc_rotation_forms
    where language = $1
      and is_active = true
    order by task_definition_id asc, form_number asc
  `, [language]);
  return rows;
}

function groupByTask<T extends { task_definition_id: string }>(rows: T[]) {
  return rows.reduce<Record<string, T[]>>((groups, row) => {
    const group = groups[row.task_definition_id] ?? [];
    group.push(row);
    groups[row.task_definition_id] = group;
    return groups;
  }, {});
}

function runnerTaskBase(definition: TaskDefinitionRow): Omit<CognitiveAssessmentRunnerTask, "content"> {
  return {
    id: definition.id,
    displayOrder: definition.display_order,
    label: TASK_LABELS[definition.id] ?? definition.id.replace(/_/g, " "),
    domain: DOMAIN_LABELS[definition.domain] ?? definition.domain,
    taskType: definition.task_type,
    contentSource: definition.content_source,
    expectedDurationSec: definition.expected_duration_sec,
  };
}

function buildRunnerTask(
  definition: TaskDefinitionRow,
  sessionId: string,
  language: CognitiveAssessmentLanguage,
  itemBankByTask: Record<string, ItemBankRow[]>,
  rotationFormsByTask: Record<string, RotationFormRow[]>,
  responseRefsByTask: Map<string, { item_bank_id: string | null; rotation_form_id: string | null }>,
): CognitiveAssessmentRunnerTask {
  const base = runnerTaskBase(definition);
  const seed = `${sessionId}:${definition.id}:${language}`;

  if (definition.content_source === "rotation") {
    const form = stablePick(rotationFormsByTask[definition.id] ?? [], seed);
    return {
      ...base,
      content: {
        ...objectData(form?.content),
        formNumber: form?.form_number ?? null,
      },
      rotationFormId: form?.id ?? null,
    };
  }

  if (definition.content_source === "static") {
    const content = localizedStaticContent(definition.content_static, language);
    const targetTimes = arrayData(content.target_times).map(String);
    const targetTime = definition.id === "clock_drawing" && targetTimes.length > 0
      ? targetTimes[stableIndex(targetTimes.length, seed)]
      : null;
    return {
      ...base,
      content: {
        ...content,
        ...(targetTime ? { target_time: targetTime } : {}),
      },
    };
  }

  if (definition.id === "similarities") {
    const items = stableList(itemBankByTask[definition.id] ?? [], seed, 4);
    return {
      ...base,
      content: {
        items: items.map((item) => ({
          id: item.id,
          difficultyTier: item.difficulty_tier,
          content: objectData(item.content),
        })),
      },
      itemBankIds: items.map((item) => item.id),
      itemBankId: null,
    };
  }

  if (definition.id === "story_recall_delayed") {
    const immediateItems = itemBankByTask.story_recall_immediate ?? [];
    const linkedId = responseRefsByTask.get("story_recall_immediate")?.item_bank_id ?? null;
    const linkedItem = linkedId
      ? immediateItems.find((item) => item.id === linkedId) ?? null
      : stablePick(immediateItems, `${sessionId}:story_recall_immediate:${language}`);
    const linkedContent = objectData(linkedItem?.content);
    return {
      ...base,
      content: {
        delayed: true,
        title: String(linkedContent.title ?? "Earlier story"),
        idea_units: arrayData(linkedContent.idea_units),
        prompt: "Without looking back, write as much as you remember from the story.",
      },
      itemBankId: linkedItem?.id ?? null,
    };
  }

  const item = stablePick(itemBankByTask[definition.id] ?? [], seed);
  return {
    ...base,
    content: objectData(item?.content),
    itemBankId: item?.id ?? null,
  };
}

async function loadScoringProfile(userId: string): Promise<{ timezone: string; profile: CognitiveScoringContext["profile"] }> {
  try {
    const { rows } = await pool.query<{
      country_code: string | null;
      city: string | null;
      region: string | null;
      timezone: string | null;
    }>(`
      select country_code, city, region, timezone
      from public.profiles
      where id = $1
      limit 1
    `, [userId]);
    const row = rows[0];
    return {
      timezone: row?.timezone || "Europe/Madrid",
      profile: { countryCode: row?.country_code ?? null, city: row?.city ?? null, region: row?.region ?? null },
    };
  } catch (error) {
    console.warn("[cognitive-assessment] Profile unavailable for scoring:", error);
    return { timezone: "Europe/Madrid", profile: {} };
  }
}

// Rebuilds the step exactly as it was served, so scoring uses server-side content
// (idea units, answer examples, clock target) rather than anything the client sends.
type ServedContentRow = {
  task_definition_id: string;
  language: string;
  item_bank_id: string | null;
  item_bank_ids: string[] | null;
  rotation_form_id: string | null;
  content: unknown;
};

/** The content this check-in actually served, by task. Empty before the pin. */
async function loadServedContent(sessionId: string): Promise<Map<string, ServedContentRow>> {
  const { rows } = await pool.query<ServedContentRow>(`
    select
      task_definition_id,
      language,
      item_bank_id::text,
      item_bank_ids::text[],
      rotation_form_id::text,
      content
    from public.cc_session_served_content
    where session_id = $1::uuid
  `, [sessionId]);
  return new Map(rows.map((row) => [row.task_definition_id, row]));
}

type DigitSpanPinRow = {
  id: string;
  content: unknown;
};

async function loadDigitSpanPin(database: Queryable, sessionId: string): Promise<DigitSpanPinRow | null> {
  const { rows } = await database.query<DigitSpanPinRow>(`
    select id::text, content
    from public.cc_session_served_content
    where session_id = $1::uuid
      and task_definition_id = 'digit_span'
    limit 1
  `, [sessionId]);
  return rows[0] ?? null;
}

async function loadDigitSpanTrials(database: Queryable, sessionId: string): Promise<StoredDigitSpanTrial[]> {
  const { rows } = await database.query<StoredDigitSpanTrial>(`
    select
      id::text,
      direction,
      length,
      attempt,
      ordinal,
      sequence_index,
      correct
    from public.cc_session_digit_trials
    where session_id = $1::uuid
    order by ordinal asc
  `, [sessionId]);
  return rows;
}

function digitSpanSummary(
  summary: ReturnType<typeof inspectDigitSpanProgress>["summary"],
): CognitiveAssessmentDigitSpanSummary {
  return {
    longestSpanForward: summary.longestSpanForward,
    longestSpanBackward: summary.longestSpanBackward,
    answeredTrials: summary.answeredTrials,
  };
}

async function lockOpenDigitSpanSession(
  database: Queryable,
  userId: string,
  sessionId: string,
): Promise<SessionRow | null> {
  const { rows } = await database.query<SessionRow>(`
    select
      id::text,
      started_at,
      completed_at,
      input_mode,
      language
    from public.cc_sessions
    where id = $1::uuid
      and user_id = $2
    for update
  `, [sessionId, userId]);
  return rows[0] ?? null;
}

async function digitSpanSavedResponse(
  database: Queryable,
  sessionId: string,
  scoringConfig: Record<string, unknown>,
) {
  const pin = await loadDigitSpanPin(database, sessionId);
  if (!pin) return null;
  const content = objectData(pin.content);
  const progress = inspectDigitSpanProgress(content, await loadDigitSpanTrials(database, sessionId));
  if (!progress.complete) return null;
  const contentMaximums = digitSpanMaximums(content);
  const forwardMax = numberValue(scoringConfig, ["forward_max_length"])
    ?? contentMaximums.forward;
  const backwardMax = numberValue(scoringConfig, ["backward_max_length"])
    ?? contentMaximums.backward;
  return {
    score: progress.summary.longestSpanForward + progress.summary.longestSpanBackward,
    max_score: forwardMax + backwardMax,
    scoring_method: "digit_span_stepwise_v2",
    scoring_version: COGNITIVE_SCORING_VERSION,
    needs_review: false,
    scoring_flags: [],
    longest_span_forward: progress.summary.longestSpanForward,
    longest_span_backward: progress.summary.longestSpanBackward,
    answered_trial_count: progress.summary.answeredTrials,
  };
}

/**
 * Every item id a task served, in one shape.
 *
 * `buildRunnerTask` sets whichever fits: `itemBankIds` for `similarities`,
 * which serves four, and `itemBankId` for every other item-bank task. Taking
 * `itemBankIds` alone pinned an EMPTY array for story recall, delayed recall
 * and both fluency tasks — they served an item and recorded none of it, which
 * leaves those exposures out of the history that exposure-aware selection is
 * meant to read. Union of both, so neither shape can be the one that is missed.
 */
function servedItemIds(task: CognitiveAssessmentRunnerTask): string[] {
  return [...new Set([
    ...(task.itemBankIds ?? []),
    ...(task.itemBankId ? [task.itemBankId] : []),
  ])];
}

/**
 * Snapshots the selection for the tasks that have no pin yet.
 *
 * Write-once by the unique constraint: a second runner fetch, or two
 * concurrent ones, conflict and do nothing, and the first pin stands. That is
 * the correct outcome — the first thing served is what the member saw.
 */
async function pinServedContent(
  sessionId: string,
  language: CognitiveAssessmentLanguage,
  tasks: CognitiveAssessmentRunnerTask[],
): Promise<void> {
  if (tasks.length === 0) return;
  const COLUMNS = 7;
  const values: unknown[] = [];
  const tuples = tasks.map((task, index) => {
    const base = index * COLUMNS;
    values.push(
      sessionId,
      task.id,
      language,
      task.itemBankId ?? null,
      servedItemIds(task),
      task.rotationFormId ?? null,
      JSON.stringify(task.content ?? {}),
    );
    return `($${base + 1}::uuid, $${base + 2}, $${base + 3}, $${base + 4}::uuid,`
      + ` $${base + 5}::uuid[], $${base + 6}::uuid, $${base + 7}::jsonb)`;
  });
  await pool.query(`
    insert into public.cc_session_served_content
      (session_id, task_definition_id, language, item_bank_id, item_bank_ids, rotation_form_id, content)
    values ${tuples.join(", ")}
    on conflict (session_id, task_definition_id) do nothing
  `, values);
}

/** A pinned row rendered back as the runner task it was served as. */
function runnerTaskFromPin(definition: TaskDefinitionRow, pin: ServedContentRow): CognitiveAssessmentRunnerTask {
  return {
    ...runnerTaskBase(definition),
    content: objectData(pin.content),
    itemBankId: pin.item_bank_id,
    itemBankIds: pin.item_bank_ids ?? [],
    rotationFormId: pin.rotation_form_id,
  };
}

/**
 * The task as this check-in served it, read back from the pin.
 *
 * Deliberately does NOT re-derive. Re-deriving ran `stablePick` against the
 * pool as it stands now, so an item deactivated, added or edited since serving
 * changed what an answer was scored against — and for `similarities`, whose
 * four item ids were recorded nowhere, there was not even a mismatch to detect.
 *
 * Null when the session was never pinned, which the caller must treat as an
 * error rather than fall back to deriving: a silent re-derive is the bug.
 */
async function loadServedTask(
  session: SessionRow,
  definition: TaskDefinitionRow,
): Promise<CognitiveAssessmentRunnerTask | null> {
  const pin = (await loadServedContent(session.id)).get(definition.id);
  return pin ? runnerTaskFromPin(definition, pin) : null;
}

async function scoreSavedResponse(
  userId: string,
  session: SessionRow,
  taskDefinitionId: string,
  responseData: Record<string, unknown>,
  submittedRefs: { itemBankId: string | null; rotationFormId: string | null },
) {
  try {
    return await scoreWithServedContent(userId, session, taskDefinitionId, responseData, submittedRefs);
  } catch (error) {
    // A scoring failure must never lose the member's answer: save it unscored.
    console.error("[cognitive-assessment] Scoring failed; saving unscored:", error);
    return { ...responseData, score: null, max_score: null, needs_review: true, scoring_flags: ["scoring_error"] };
  }
}

async function scoreWithServedContent(
  userId: string,
  session: SessionRow,
  taskDefinitionId: string,
  responseData: Record<string, unknown>,
  submittedRefs: { itemBankId: string | null; rotationFormId: string | null },
) {
  const definition = (await loadTaskDefinitions()).find((row) => row.id === taskDefinitionId);
  if (!definition) return responseData;
  const [task, scoringProfile] = await Promise.all([
    loadServedTask(session, definition),
    loadScoringProfile(userId),
  ]);
  // No pin means nobody can say what this member was shown. Scoring anyway
  // would mean re-deriving the selection, which is the bug: it scores against
  // whatever the pool says now. Hold the answer for a human instead.
  if (!task) {
    return {
      ...responseData,
      score: null,
      max_score: null,
      needs_review: true,
      scoring_flags: ["served_content_missing"],
    };
  }
  const scoring = scoreCognitiveTask({
    taskId: taskDefinitionId,
    scoringConfig: objectData(definition.scoring_config),
    content: objectData(task.content),
    response: responseData,
    context: {
      now: new Date(),
      timezone: scoringProfile.timezone,
      language: normalizeAssessmentLanguage(session.language),
      profile: scoringProfile.profile,
    },
  });
  // The pin is the authority, so a disagreement with what the client echoed
  // back no longer changes the score — it only says the client sent something
  // other than what was pinned, which is worth a human's eye.
  const refMismatch = (task.itemBankId && submittedRefs.itemBankId && task.itemBankId !== submittedRefs.itemBankId)
    || (task.rotationFormId && submittedRefs.rotationFormId && task.rotationFormId !== submittedRefs.rotationFormId);
  if (refMismatch) {
    scoring.needs_review = true;
    scoring.flags.push("served_content_mismatch");
  }
  return buildScoredResponseData(responseData, scoring);
}

async function buildRunnerSession(session: SessionRow): Promise<CognitiveAssessmentRunnerSession> {
  const language = normalizeAssessmentLanguage(session.language);
  const [definitions, itemBankRows, rotationFormRows, completedTaskIds, responseRefsByTask] = await Promise.all([
    loadTaskDefinitions(),
    loadRunnerItemBank(language),
    loadRunnerRotationForms(language),
    loadCompletedTaskIds(session.id),
    loadResponseRefs(session.id),
  ]);
  const itemBankByTask = groupByTask(itemBankRows);
  const rotationFormsByTask = groupByTask(rotationFormRows);

  // Serve from the pin wherever one exists, and pin whatever is not pinned yet.
  // Selection therefore happens ONCE per task per check-in, on the first fetch
  // — which is the session-create call — and every later fetch replays it. A
  // member who reloads mid-check-in sees the same prompts, and the scorer reads
  // back the same content rather than re-running the selection against a pool
  // that may have moved under it.
  const pinned = await loadServedContent(session.id);
  const tasks = definitions.map((definition) => {
    const pin = pinned.get(definition.id);
    return pin
      ? runnerTaskFromPin(definition, pin)
      : buildRunnerTask(definition, session.id, language, itemBankByTask, rotationFormsByTask, responseRefsByTask);
  });
  const unpinned = tasks.filter((task) => !pinned.has(task.id));
  if (unpinned.length) {
    await pinServedContent(session.id, language, unpinned);
    // Re-read rather than trust the insert: a concurrent fetch may have won the
    // race, and that pin — not this one — is what the member was shown.
    const settled = await loadServedContent(session.id);
    for (let index = 0; index < tasks.length; index += 1) {
      const definition = definitions[index]!;
      const pin = settled.get(definition.id);
      if (pin) tasks[index] = runnerTaskFromPin(definition, pin);
    }
  }

  return {
    sessionId: session.id,
    startedAt: iso(session.started_at),
    completedAt: iso(session.completed_at),
    language,
    inputMode: "wizard",
    completedTaskIds,
    // Redact AFTER pinning, never before. The pin is what `scoreWithServedContent`
    // scores from, so it must keep the scoring key; the client must not get it.
    // `runnerTaskFromPin` above is deliberately left un-redacted for that reason
    // — it feeds scoring as well as this response.
    tasks: tasks.map(redactRunnerTaskContent),
  };
}

/**
 * The id of the completed check a window may be cut at, or null when this
 * member has no such check.
 *
 * Deliberately returns the id and NOTHING else. `completed_at` must not come
 * back through Node: `now()` writes microseconds, the `pg` default parser
 * builds a JavaScript `Date`, and a `Date` holds milliseconds — so `.123456`
 * returns as `.123000`. Sent back as a bound, that truncated value is LESS
 * than the row it came from, and a `<=` window would then exclude the cut
 * check from its own window, silently describing the previous one. The window
 * query below resolves the cut's timestamp inside SQL instead.
 *
 * Still a separate statement from the window so an unknown session id is a
 * visible null rather than a silently empty result set.
 */
async function loadSessionCutId(userId: string, sessionId: string): Promise<string | null> {
  const { rows } = await pool.query<{ id: string }>(`
    select s.id::text
    from public.cc_sessions s
    where s.user_id = $1
      and s.id = $2
      and s.completed_at is not null
      and s.abandoned = false
    limit 1
  `, [userId, sessionId]);
  return rows[0]?.id ?? null;
}

/**
 * The member's completed checks, newest first.
 *
 * `cutSessionId`, when given, ends the window at that check: the sessions a
 * saved report may compare itself against are the ones that existed when it
 * was written, and nothing after. Two points on the comparison:
 *
 * - It is row-wise over (completed_at, id). `completed_at` alone is not a
 *   total order — two checks can share a timestamp — so a bound on the
 *   timestamp would either drop the cut row's twin or admit it.
 * - The cut's own (completed_at, id) is read in SQL from the id, never passed
 *   in. See `loadSessionCutId` for why a timestamp that has been through Node
 *   cannot be used as this bound.
 */
async function loadCompletedSessions(userId: string, limit: number, cutSessionId: string | null = null) {
  const params: unknown[] = [userId, limit];
  let cutClause = "";
  if (cutSessionId) {
    params.push(cutSessionId);
    cutClause = `and (s.completed_at, s.id) <= (
        select c.completed_at, c.id from public.cc_sessions c where c.id = $3::uuid
      )`;
  }
  const { rows } = await pool.query<SessionRow & { response_count: string }>(`
    select
      s.id::text,
      s.started_at,
      s.completed_at,
      s.input_mode,
      s.language,
      count(r.id)::text as response_count
    from public.cc_sessions s
    left join public.cc_task_responses r on r.session_id = s.id
    where s.user_id = $1
      and s.completed_at is not null
      and s.abandoned = false
      ${cutClause}
    group by s.id, s.started_at, s.completed_at, s.input_mode, s.language
    order by s.completed_at desc, s.id desc
    limit $2
  `, params);
  return rows;
}

async function loadSession(userId: string, sessionId: string) {
  const { rows } = await pool.query<SessionRow & { response_count: string }>(`
    select
      s.id::text,
      s.started_at,
      s.completed_at,
      s.input_mode,
      s.language,
      count(r.id)::text as response_count
    from public.cc_sessions s
    left join public.cc_task_responses r on r.session_id = s.id
    where s.user_id = $1
      and s.id = $2::uuid
      and s.completed_at is not null
      and s.abandoned = false
    group by s.id, s.started_at, s.completed_at, s.input_mode, s.language
    limit 1
  `, [userId, sessionId]);
  return rows[0] ?? null;
}

async function loadPreviousSession(userId: string, completedAt: Date | string | null) {
  if (!completedAt) return null;
  const { rows } = await pool.query<SessionRow & { response_count: string }>(`
    select
      s.id::text,
      s.started_at,
      s.completed_at,
      s.input_mode,
      s.language,
      count(r.id)::text as response_count
    from public.cc_sessions s
    left join public.cc_task_responses r on r.session_id = s.id
    where s.user_id = $1
      and s.completed_at is not null
      and s.completed_at < $2::timestamptz
      and s.abandoned = false
    group by s.id, s.started_at, s.completed_at, s.input_mode, s.language
    order by s.completed_at desc
    limit 1
  `, [userId, completedAt]);
  return rows[0] ? historyItem(rows[0], Number(rows[0].response_count ?? 0)) : null;
}

async function loadResponses(sessionId: string) {
  const { rows } = await pool.query<ResponseRow>(`
    select
      r.id::text,
      r.task_definition_id,
      r.completed_at,
      r.response_data,
      td.domain,
      td.task_type,
      td.display_order
    from public.cc_task_responses r
    left join public.cc_task_definitions td on td.id = r.task_definition_id
    where r.session_id = $1::uuid
    order by td.display_order asc nulls last, r.started_at asc
  `, [sessionId]);
  return rows;
}

async function loadResponsesForSessions(sessionIds: string[]) {
  if (sessionIds.length === 0) return new Map<string, CognitiveTrendResponseRow[]>();

  const { rows } = await pool.query<HistoryResponseRow>(`
    select
      r.session_id::text,
      r.id::text,
      r.task_definition_id,
      r.completed_at,
      r.response_data,
      td.domain,
      td.task_type,
      td.display_order
    from public.cc_task_responses r
    left join public.cc_task_definitions td on td.id = r.task_definition_id
    where r.session_id = any($1::uuid[])
    order by r.session_id asc, td.display_order asc nulls last, r.started_at asc
  `, [sessionIds]);

  return rows.reduce((groups, row) => {
    const group = groups.get(row.session_id) ?? [];
    group.push(row);
    groups.set(row.session_id, group);
    return groups;
  }, new Map<string, CognitiveTrendResponseRow[]>());
}

function programEnrollmentFromRow(row: ProgramEnrollmentRow | null): CognitiveAssessmentProgramEnrollment | null {
  if (!row || row.status !== "active") return null;
  return {
    status: row.status,
    startDate: dateOnly(row.start_date),
    frequency: normalizeProgramFrequency(row.frequency),
    reminderTime: timeOnly(row.reminder_time),
    timezone: row.timezone || "Europe/Madrid",
    joinedAt: iso(row.joined_at),
    updatedAt: iso(row.updated_at),
    nextRunAt: iso(row.next_run_at),
    scheduledInteractionId: row.scheduled_interaction_id,
  };
}

function programSessionSummary(
  row: ProgramSessionRow | null,
  includeStartedAt: boolean,
): CognitiveAssessmentProgramSessionSummary | null {
  if (!row) return null;
  return {
    sessionId: row.id,
    startedAt: includeStartedAt ? iso(row.started_at) : undefined,
    completedAt: includeStartedAt ? undefined : iso(row.completed_at),
    tasksCompleted: countNumber(row.response_count),
    totalTasks: ASSESSMENT_TASK_TOTAL,
  };
}

function parseIsoDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function programReminderStatus(
  enrollment: CognitiveAssessmentProgramEnrollment | null,
  enrollmentRow: ProgramEnrollmentRow | null,
  latestReport: CognitiveAssessmentProgramSessionSummary | null,
): CognitiveAssessmentProgramReminderStatus {
  if (!enrollment) {
    return {
      state: "not_scheduled",
      nextRunAt: null,
      dueSince: null,
    };
  }

  const nextRunAt = enrollment?.nextRunAt ?? null;
  const latestReminderAt = iso(enrollmentRow?.latest_reminder_at);
  const latestReportCompletedAt = latestReport?.completedAt ?? null;
  const latestReminderDate = parseIsoDate(latestReminderAt);
  const latestReportDate = parseIsoDate(latestReportCompletedAt);
  const hasPendingReminder = Boolean(
    latestReminderDate && (!latestReportDate || latestReportDate.getTime() < latestReminderDate.getTime()),
  );
  const nextRunDate = parseIsoDate(nextRunAt);
  const dueBySchedule = Boolean(nextRunDate && nextRunDate.getTime() <= Date.now());

  if (hasPendingReminder || dueBySchedule) {
    return {
      state: "due",
      nextRunAt,
      dueSince: latestReminderAt ?? nextRunAt,
    };
  }

  return {
    state: nextRunAt ? "upcoming" : "not_scheduled",
    nextRunAt,
    dueSince: null,
  };
}

async function loadProgramStatus(
  userId: string,
  database: Queryable = pool,
): Promise<CognitiveAssessmentProgramStatusResponse> {
  const [enrollmentResult, unfinishedResult, latestReportResult, countResult] = await Promise.all([
    database.query<ProgramEnrollmentRow>(`
      select
        e.user_id::text,
        e.status,
        e.start_date,
        e.frequency,
        e.reminder_time::text,
        e.timezone,
        e.scheduled_interaction_id::text,
        e.joined_at,
        e.updated_at,
        si.next_run_at,
        (
          select il.scheduled_for
          from public.interaction_logs il
          where il.user_id = e.user_id::text
            and il.scheduled_interaction_id = e.scheduled_interaction_id
            and il.interaction_type = 'BRAIN_COACH'
            and il.outcome in ('REMINDER_QUEUED', 'REMINDER_SKIPPED')
          order by il.scheduled_for desc nulls last, il.created_at desc
          limit 1
        ) as latest_reminder_at
      from public.cc_program_enrollments e
      left join public.scheduled_interactions si on si.id = e.scheduled_interaction_id
      where e.user_id = $1
      limit 1
    `, [userId]),
    database.query<ProgramSessionRow>(`
      select
        s.id::text,
        s.started_at,
        s.completed_at,
        count(r.id)::int as response_count
      from public.cc_sessions s
      left join public.cc_task_responses r on r.session_id = s.id
      where s.user_id = $1
        and s.completed_at is null
        and s.abandoned = false
      group by s.id, s.started_at, s.completed_at
      order by s.started_at desc
      limit 1
    `, [userId]),
    database.query<ProgramSessionRow>(`
      select
        s.id::text,
        s.started_at,
        s.completed_at,
        count(r.id)::int as response_count
      from public.cc_sessions s
      left join public.cc_task_responses r on r.session_id = s.id
      where s.user_id = $1
        and s.completed_at is not null
        and s.abandoned = false
      group by s.id, s.started_at, s.completed_at
      order by s.completed_at desc
      limit 1
    `, [userId]),
    database.query<CountRow>(`
      select count(*)::int as count
      from public.cc_sessions
      where user_id = $1
        and completed_at is not null
        and abandoned = false
    `, [userId]),
  ]);

  const enrollmentRow = enrollmentResult.rows[0] ?? null;
  const enrollment = programEnrollmentFromRow(enrollmentRow);
  const latestReport = programSessionSummary(latestReportResult.rows[0] ?? null, false);
  return {
    joined: Boolean(enrollment),
    enrollment,
    reminderStatus: programReminderStatus(enrollment, enrollmentRow, latestReport),
    latestUnfinishedSession: programSessionSummary(unfinishedResult.rows[0] ?? null, true),
    latestReport,
    completedReportCount: countNumber(countResult.rows[0]?.count),
    totalTasks: ASSESSMENT_TASK_TOTAL,
  };
}

async function upsertProgramReminder(input: {
  userId: string;
  actorUserId: string;
  startDate: string;
  frequency: CognitiveAssessmentProgramFrequency;
  reminderTime: string;
  timezone: string;
  preferredLanguage: CognitiveAssessmentLanguage;
  existingScheduleId?: string | null;
  database: Queryable;
}) {
  const nextRunAt = computeNextAssessmentRunAt({
    startDate: input.startDate,
    reminderTime: input.reminderTime,
    timezone: input.timezone,
    frequency: input.frequency,
  });
  const frequencyType = scheduledInteractionFrequencyType(input.frequency);
  const daysOfWeek = scheduledInteractionDaysOfWeek(input.startDate);
  const frequencyValue = {
    source: "cognitive_assessment",
    cadence: input.frequency,
    start_date: input.startDate,
    reminder_time: input.reminderTime,
  };

  const existingResult = input.existingScheduleId
    ? await input.database.query<{ id: string }>(`
        select id::text
        from public.scheduled_interactions
        where id = $1::uuid
          and user_id = $2
        limit 1
      `, [input.existingScheduleId, input.userId])
    : await input.database.query<{ id: string }>(`
        select id::text
        from public.scheduled_interactions
        where user_id = $1
          and interaction_type = 'BRAIN_COACH'
          and source_ref_id = 'cognitive_assessment'
          and status <> 'CANCELLED'
        order by updated_at desc
        limit 1
      `, [input.userId]);

  const existingId = existingResult.rows[0]?.id ?? null;
  if (existingId) {
    const { rows } = await input.database.query<{ id: string }>(`
      update public.scheduled_interactions
      set
        friendly_label = 'Cognitive Assessment',
        user_description = 'A gentle reminder to complete your Cognitive Assessment.',
        status = 'ACTIVE',
        frequency_type = $1,
        frequency_value = $2::jsonb,
        days_of_week = $3::text[],
        times_of_day = $4::text[],
        timezone = $5,
        preferred_language = $6,
        next_run_at = $7::timestamptz,
        is_paused = false,
        pause_until = null,
        pause_reason = null,
        updated_by = $8,
        updated_at = now()
      where id = $9::uuid
      returning id::text
    `, [
      frequencyType,
      JSON.stringify(frequencyValue),
      daysOfWeek,
      [input.reminderTime],
      input.timezone,
      input.preferredLanguage,
      nextRunAt,
      input.actorUserId,
      existingId,
    ]);
    return rows[0]?.id ?? existingId;
  }

  const { rows } = await input.database.query<{ id: string }>(`
    insert into public.scheduled_interactions
      (user_id, interaction_type, friendly_label, user_description, source_ref_id,
       status, frequency_type, frequency_value, days_of_week, times_of_day, timezone,
       preferred_language, next_run_at, consent_required, consent_status,
       admin_edit_allowed, created_by, updated_by)
    values
      ($1, 'BRAIN_COACH', 'Cognitive Assessment', 'A gentle reminder to complete your Cognitive Assessment.',
       'cognitive_assessment', 'ACTIVE', $2, $3::jsonb, $4::text[], $5::text[], $6,
       $7, $8::timestamptz, false, 'not_required', false, $9, $9)
    returning id::text
  `, [
    input.userId,
    frequencyType,
    JSON.stringify(frequencyValue),
    daysOfWeek,
    [input.reminderTime],
    input.timezone,
    input.preferredLanguage,
    nextRunAt,
    input.actorUserId,
  ]);
  return rows[0]?.id ?? null;
}

function schemaMissingResponse(error: unknown, res: Response) {
  const code = typeof error === "object" && error && "code" in error ? String((error as { code?: unknown }).code) : "";
  if (code === "42P01") {
    return res.status(503).json({
      error: "Cognitive Assessment tables are not available in this database yet.",
    });
  }
  return null;
}

router.get("/program", async (req: Request, res: Response) => {
  const userId = requireMemberId(req, res);
  if (!userId) return;

  try {
    return res.json(await loadProgramStatus(userId));
  } catch (error) {
    const handled = schemaMissingResponse(error, res);
    if (handled) return handled;
    console.error("[cognitive-assessment] Program status failed:", error);
    return res.status(500).json({ error: "Cognitive Assessment program could not be loaded." });
  }
});

router.post("/program/join", async (req: Request, res: Response) => {
  const userId = requireMemberId(req, res);
  if (!userId) return;

  const parsed = joinProgramSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid Cognitive Assessment program setup.", details: parsed.error.flatten() });
  }

  const client = await pool.connect();
  try {
    await client.query("begin");
    const existing = await client.query<{ scheduled_interaction_id: string | null }>(`
      select scheduled_interaction_id::text
      from public.cc_program_enrollments
      where user_id = $1
      limit 1
    `, [userId]);
    const scheduledInteractionId = await upsertProgramReminder({
      userId,
      actorUserId: userId,
      startDate: parsed.data.startDate,
      frequency: parsed.data.frequency,
      reminderTime: parsed.data.reminderTime,
      timezone: parsed.data.timezone,
      preferredLanguage: normalizeAssessmentLanguage(req.headers["x-vyva-language"]),
      existingScheduleId: existing.rows[0]?.scheduled_interaction_id ?? null,
      database: client,
    });

    await client.query(`
      insert into public.cc_program_enrollments
        (user_id, status, start_date, frequency, reminder_time, timezone, scheduled_interaction_id, joined_at, updated_at)
      values
        ($1, 'active', $2::date, $3, $4::time, $5, $6::uuid, now(), now())
      on conflict (user_id) do update set
        status = 'active',
        start_date = excluded.start_date,
        frequency = excluded.frequency,
        reminder_time = excluded.reminder_time,
        timezone = excluded.timezone,
        scheduled_interaction_id = excluded.scheduled_interaction_id,
        updated_at = now()
    `, [
      userId,
      parsed.data.startDate,
      parsed.data.frequency,
      parsed.data.reminderTime,
      parsed.data.timezone,
      scheduledInteractionId,
    ]);

    await client.query("commit");
    const response: CognitiveAssessmentProgramJoinResponse = {
      program: await loadProgramStatus(userId),
    };
    return res.status(201).json(response);
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    const handled = schemaMissingResponse(error, res);
    if (handled) return handled;
    console.error("[cognitive-assessment] Program join failed:", error);
    return res.status(500).json({ error: "Cognitive Assessment program could not be joined." });
  } finally {
    client.release();
  }
});

router.post("/sessions", async (req: Request, res: Response) => {
  const userId = requireMemberId(req, res);
  if (!userId) return;

  const parsed = startSessionSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid assessment start request.", details: parsed.error.flatten() });
  }

  const language = parsed.data.language ?? normalizeAssessmentLanguage(req.headers["x-vyva-language"]);
  const { week, year } = currentWeekAndYear();

  try {
    const readiness = await loadCognitiveAssessmentReadiness();
    const languageStatus = readiness.languages.find((item) => item.language === language);
    if (!readiness.taskDefinitions.ready || !languageStatus?.ready) {
      return res.status(409).json({
        error: "Cognitive Assessment is not ready for this language yet.",
        code: "COGNITIVE_ASSESSMENT_NOT_READY",
        language,
        blockers: cognitiveReadinessBlockersForLanguage(readiness, language),
      });
    }

    const { rows } = await pool.query<SessionRow>(`
      insert into public.cc_sessions
        (user_id, input_mode, language, week_of_year, year)
      values
        ($1, 'wizard', $2, $3, $4)
      returning
        id::text,
        started_at,
        completed_at,
        input_mode,
        language
    `, [userId, language, week, year]);
    const session = await buildRunnerSession(rows[0]);
    const response: CognitiveAssessmentStartSessionResponse = { session };
    return res.json(response);
  } catch (error) {
    const handled = schemaMissingResponse(error, res);
    if (handled) return handled;
    console.error("[cognitive-assessment] Start session failed:", error);
    return res.status(500).json({ error: "Cognitive Assessment could not be started." });
  }
});

router.get("/sessions/:sessionId", async (req: Request, res: Response) => {
  const userId = requireMemberId(req, res);
  if (!userId) return;

  const sessionId = routeParam(req.params.sessionId);
  if (!sessionId || !isUuid(sessionId)) return res.status(400).json({ error: "Invalid assessment session." });

  try {
    // Loading an unfinished check-in IS the member resuming it, so this is
    // where an earlier abandonment is cleared. It runs before the read so the
    // session the runner receives is never one it would be refused at the end.
    const resumed = await reactivateIfAbandoned(userId, sessionId);
    if (resumed) {
      console.info("[cognitive-assessment] Resumed a session previously marked abandoned:", sessionId);
    }
    const session = await loadSessionForUser(userId, sessionId);
    const response: CognitiveAssessmentLoadSessionResponse = {
      session: session ? await buildRunnerSession(session) : null,
    };
    return res.json(response);
  } catch (error) {
    const handled = schemaMissingResponse(error, res);
    if (handled) return handled;
    console.error("[cognitive-assessment] Load session failed:", error);
    return res.status(500).json({ error: "Cognitive Assessment session could not be loaded." });
  }
});

/**
 * Issues (or replays) exactly one digit-span trial.
 *
 * POST is intentional: the first call creates the authoritative trial row.
 * Locking the session makes progression and issuance one transaction; the
 * unique constraints in migration 0135 are the fail-closed backstop.
 */
router.post("/sessions/:sessionId/digit-span/current", cognitiveAssessmentWriteLimiter, async (req: Request, res: Response) => {
  const userId = requireMemberId(req, res);
  if (!userId) return;

  const sessionId = routeParam(req.params.sessionId);
  if (!sessionId || !isUuid(sessionId)) return res.status(400).json({ error: "Invalid assessment session." });

  const client = await pool.connect();
  try {
    await client.query("begin");
    const session = await lockOpenDigitSpanSession(client, userId, sessionId);
    if (!session) {
      await client.query("rollback");
      return res.status(404).json({ error: "Assessment session not found." });
    }
    if (session.completed_at) {
      await client.query("rollback");
      return res.status(409).json({ error: "This assessment has already been completed." });
    }

    await client.query(`
      update public.cc_sessions
      set abandoned = false,
          abandon_task_id = null
      where id = $1::uuid
        and abandoned = true
    `, [sessionId]);

    const pin = await loadDigitSpanPin(client, sessionId);
    if (!pin) {
      await client.query("rollback");
      return res.status(409).json({ error: "Digit span content was not pinned for this session." });
    }

    let rows = await loadDigitSpanTrials(client, sessionId);
    let progress = inspectDigitSpanProgress(objectData(pin.content), rows);
    if (!progress.outstanding && progress.next) {
      const next = progress.next;
      await client.query(`
        insert into public.cc_session_digit_trials
          (user_id, session_id, served_content_id, task_definition_id,
           direction, length, attempt, ordinal, sequence_index)
        values
          ($1, $2::uuid, $3::uuid, 'digit_span', $4, $5, $6, $7, $8)
        on conflict do nothing
      `, [
        userId,
        sessionId,
        pin.id,
        next.direction,
        next.length,
        next.attempt,
        rows.length,
        next.sequenceIndex,
      ]);
      // Re-read is required even with the session lock: the unique constraints
      // decide the winner if two transactions were already queued.
      rows = await loadDigitSpanTrials(client, sessionId);
      progress = inspectDigitSpanProgress(objectData(pin.content), rows);
    }
    if (!progress.complete && !progress.outstanding) {
      throw new Error("digit_span issuance did not settle on an outstanding trial");
    }

    await client.query("commit");
    const current = progress.outstanding;
    const response: CognitiveAssessmentDigitSpanCurrentResponse = {
      complete: progress.complete,
      trial: current ? {
        id: current.id,
        direction: current.trial.direction,
        length: current.trial.length,
        sequence: current.trial.sequence,
      } : null,
      summary: digitSpanSummary(progress.summary),
    };
    return res.json(response);
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    const handled = schemaMissingResponse(error, res);
    if (handled) return handled;
    console.error("[cognitive-assessment] Digit span issuance failed:", error);
    return res.status(500).json({ error: "The next digit span trial could not be loaded." });
  } finally {
    client.release();
  }
});

/** Scores one issued trial and consumes it exactly once. The raw answer is never stored. */
router.post("/sessions/:sessionId/digit-span/answer", cognitiveAssessmentWriteLimiter, async (req: Request, res: Response) => {
  const userId = requireMemberId(req, res);
  if (!userId) return;

  const sessionId = routeParam(req.params.sessionId);
  if (!sessionId || !isUuid(sessionId)) return res.status(400).json({ error: "Invalid assessment session." });
  const parsed = digitSpanAnswerSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid digit span answer.", details: parsed.error.flatten() });
  }

  const client = await pool.connect();
  try {
    await client.query("begin");
    const session = await lockOpenDigitSpanSession(client, userId, sessionId);
    if (!session) {
      await client.query("rollback");
      return res.status(404).json({ error: "Assessment session not found." });
    }
    if (session.completed_at) {
      await client.query("rollback");
      return res.status(409).json({ error: "This assessment has already been completed." });
    }

    await client.query(`
      update public.cc_sessions
      set abandoned = false,
          abandon_task_id = null
      where id = $1::uuid
        and abandoned = true
    `, [sessionId]);

    const pin = await loadDigitSpanPin(client, sessionId);
    if (!pin) {
      await client.query("rollback");
      return res.status(409).json({ error: "Digit span content was not pinned for this session." });
    }

    let rows = await loadDigitSpanTrials(client, sessionId);
    let progress = inspectDigitSpanProgress(objectData(pin.content), rows);
    const requested = rows.find((row) => row.id === parsed.data.trialId);
    if (!requested) {
      await client.query("rollback");
      return res.status(404).json({ error: "Digit span trial not found." });
    }

    if (requested.correct !== null) {
      await client.query("commit");
      const response: CognitiveAssessmentDigitSpanAnswerResponse = {
        accepted: false,
        alreadyAnswered: true,
        correct: requested.correct,
        complete: progress.complete,
        summary: digitSpanSummary(progress.summary),
      };
      return res.json(response);
    }

    if (!progress.outstanding || progress.outstanding.id !== requested.id) {
      await client.query("rollback");
      return res.status(409).json({ error: "This is not the current digit span trial." });
    }

    const correct = scoreDigitSpanAnswer(progress.outstanding.trial, parsed.data.answer);
    const consumed = await client.query<{ correct: boolean }>(`
      update public.cc_session_digit_trials
      set answered_at = now(),
          correct = $4
      where id = $1::uuid
        and session_id = $2::uuid
        and user_id = $3
        and answered_at is null
      returning correct
    `, [requested.id, sessionId, userId, correct]);

    // The session lock normally makes this one row. The predicate and re-read
    // make a repeated or racing request idempotent even if that assumption is
    // changed later.
    rows = await loadDigitSpanTrials(client, sessionId);
    progress = inspectDigitSpanProgress(objectData(pin.content), rows);
    const settled = rows.find((row) => row.id === requested.id);
    if (!settled || settled.correct === null) {
      throw new Error("digit_span answer was not consumed");
    }

    await client.query("commit");
    const response: CognitiveAssessmentDigitSpanAnswerResponse = {
      accepted: Boolean(consumed.rows[0]),
      alreadyAnswered: !consumed.rows[0],
      correct: settled.correct,
      complete: progress.complete,
      summary: digitSpanSummary(progress.summary),
    };
    return res.json(response);
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    const handled = schemaMissingResponse(error, res);
    if (handled) return handled;
    console.error("[cognitive-assessment] Digit span answer failed:", error);
    return res.status(500).json({ error: "The digit span answer could not be saved." });
  } finally {
    client.release();
  }
});

router.post("/sessions/:sessionId/responses", cognitiveAssessmentWriteLimiter, async (req: Request, res: Response) => {
  const userId = requireMemberId(req, res);
  if (!userId) return;

  const sessionId = routeParam(req.params.sessionId);
  if (!sessionId || !isUuid(sessionId)) return res.status(400).json({ error: "Invalid assessment session." });

  const parsed = saveResponseSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid assessment response.", details: parsed.error.flatten() });
  }

  const { taskDefinitionId, responseData, itemBankId = null, rotationFormId = null } = parsed.data;
  const client = await pool.connect();

  try {
    await client.query("begin");
    const sessionResult = await client.query<SessionRow>(`
      select
        id::text,
        started_at,
        completed_at,
        input_mode,
        language
      from public.cc_sessions
      where id = $1::uuid
        and user_id = $2
      for update
    `, [sessionId, userId]);
    const session = sessionResult.rows[0];
    if (!session) {
      await client.query("rollback");
      return res.status(404).json({ error: "Assessment session not found." });
    }
    if (session.completed_at) {
      await client.query("rollback");
      return res.status(409).json({ error: "This assessment has already been completed." });
    }

    // Saving an answer is the member working, so it clears an abandonment the
    // same way loading the session does. The load path covers the ordinary
    // resume; this covers a client that answers without re-reading the session
    // first, which would otherwise accumulate answers into a session that
    // `/complete` then refuses. Inside the transaction that already holds the
    // row, so it cannot race the save.
    await client.query(`
      update public.cc_sessions
      set abandoned = false,
          abandon_task_id = null
      where id = $1::uuid
        and abandoned = true
    `, [sessionId]);

    const taskResult = await client.query<{ id: string; scoring_config: unknown }>(`
      select id, scoring_config
      from public.cc_task_definitions
      where id = $1
        and is_active = true
        and supports_wizard = true
      limit 1
    `, [taskDefinitionId]);
    if (!taskResult.rows[0]) {
      await client.query("rollback");
      return res.status(400).json({ error: "Assessment step is not available." });
    }

    // What this check-in pinned for this task, if anything. An id that IS the
    // pin is accepted even when the pool has since retired it.
    //
    // Without this, pinning made a check-in unfinishable: the pin replays the
    // same id on every fetch, so if the item or form were deactivated after the
    // session started, the active-only check below would refuse the answer with
    // HTTP 400 for good. Re-derivation used to paper over that by silently
    // selecting a different item — which is the bug this PR exists to remove,
    // so the fix belongs here rather than in the selection.
    const pinResult = await client.query<{ item_bank_ids: string[] | null; rotation_form_id: string | null }>(`
      select item_bank_ids::text[], rotation_form_id::text
      from public.cc_session_served_content
      where session_id = $1::uuid
        and task_definition_id = $2
      limit 1
    `, [sessionId, taskDefinitionId]);
    const pinnedItemIds = new Set(pinResult.rows[0]?.item_bank_ids ?? []);
    const pinnedFormId = pinResult.rows[0]?.rotation_form_id ?? null;

    if (itemBankId && !pinnedItemIds.has(itemBankId)) {
      const itemResult = await client.query<{ task_definition_id: string }>(`
        select task_definition_id
        from public.cc_item_bank
        where id = $1::uuid
          and language = $2
          and is_active = true
          and rejected = false
        limit 1
      `, [itemBankId, session.language]);
      const itemTaskId = itemResult.rows[0]?.task_definition_id;
      const allowedItemTasks = taskDefinitionId === "story_recall_delayed"
        ? ["story_recall_immediate", "story_recall_delayed"]
        : [taskDefinitionId];
      if (!itemTaskId || !allowedItemTasks.includes(itemTaskId)) {
        await client.query("rollback");
        return res.status(400).json({ error: "Assessment content is no longer available." });
      }
    }

    if (rotationFormId && rotationFormId !== pinnedFormId) {
      const formResult = await client.query<{ task_definition_id: string }>(`
        select task_definition_id
        from public.cc_rotation_forms
        where id = $1::uuid
          and language = $2
          and is_active = true
        limit 1
      `, [rotationFormId, session.language]);
      if (formResult.rows[0]?.task_definition_id !== taskDefinitionId) {
        await client.query("rollback");
        return res.status(400).json({ error: "Assessment form is no longer available." });
      }
    }

    const scoredResponseData = taskDefinitionId === "digit_span"
      ? await digitSpanSavedResponse(client, sessionId, objectData(taskResult.rows[0].scoring_config))
      : await scoreSavedResponse(userId, session, taskDefinitionId, responseData, {
        itemBankId,
        rotationFormId,
      });
    if (!scoredResponseData) {
      await client.query("rollback");
      return res.status(409).json({ error: "Complete the server-guided digit span trials before saving this step." });
    }

    await client.query(`
      delete from public.cc_task_responses
      where session_id = $1::uuid
        and task_definition_id = $2
    `, [sessionId, taskDefinitionId]);

    await client.query(`
      insert into public.cc_task_responses
        (session_id, task_definition_id, item_bank_id, rotation_form_id, started_at, completed_at, input_mode, response_data)
      values
        ($1::uuid, $2, $3::uuid, $4::uuid, now(), now(), 'wizard', $5::jsonb)
    `, [
      sessionId,
      taskDefinitionId,
      itemBankId,
      rotationFormId,
      JSON.stringify(scoredResponseData),
    ]);

    await client.query("commit");
    const completedTaskIds = await loadCompletedTaskIds(sessionId);
    const response: CognitiveAssessmentSaveResponseResponse = { saved: true, completedTaskIds };
    return res.json(response);
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    const handled = schemaMissingResponse(error, res);
    if (handled) return handled;
    console.error("[cognitive-assessment] Save response failed:", error);
    return res.status(500).json({ error: "Assessment response could not be saved." });
  } finally {
    client.release();
  }
});

router.post("/sessions/:sessionId/complete", async (req: Request, res: Response) => {
  const userId = requireMemberId(req, res);
  if (!userId) return;

  const sessionId = routeParam(req.params.sessionId);
  if (!sessionId || !isUuid(sessionId)) return res.status(400).json({ error: "Invalid assessment session." });

  try {
    const { rows } = await pool.query<{ id: string }>(`
      update public.cc_sessions
      set completed_at = coalesce(completed_at, now())
      where id = $1::uuid
        and user_id = $2
        and abandoned = false
      returning id::text
    `, [sessionId, userId]);
    if (!rows[0]) return res.status(404).json({ error: "Assessment session not found." });

    await markCognitiveAssessmentReminderCompleted({ userId }).catch((error) => {
      console.error("[cognitive-assessment] Schedule completion update failed:", error);
    });

    const response: CognitiveAssessmentCompleteSessionResponse = {
      sessionId: rows[0].id,
      reportUrl: `/mind-memory/cognitive-assessment/report/${rows[0].id}`,
    };
    return res.json(response);
  } catch (error) {
    const handled = schemaMissingResponse(error, res);
    if (handled) return handled;
    console.error("[cognitive-assessment] Complete session failed:", error);
    return res.status(500).json({ error: "Assessment session could not be completed." });
  }
});

/**
 * Records that a member left a check-in before finishing, and which task they
 * were on when they did.
 *
 * `cc_sessions.abandoned` is already read in seven places — the active-session
 * lookup, the trend queries and the completion update all filter on
 * `abandoned = false` — but nothing has ever written it. So an unfinished
 * session has stayed indistinguishable from one still in progress, and
 * `abandon_task_id` has never held a value. The read side needs no change;
 * this is the missing write.
 *
 * Three properties the caller depends on:
 *
 *   Idempotent. The runner fires this from more than one exit route, and a
 *   member who navigates away triggers both the explicit path and the
 *   unmount. `coalesce(abandon_task_id, …)` keeps the FIRST task recorded,
 *   because that is where the member actually stopped; a later call reports
 *   success without moving it.
 *
 *   It can never undo a completion. `completed_at is null` is in the where
 *   clause, so a finished check-in cannot be marked abandoned by a late
 *   beacon arriving after the member reached the report.
 *
 *   An unrecognised task id never costs us the abandonment. The id is matched
 *   against the active task definitions inside the statement; if it does not
 *   resolve, the session is still marked abandoned and only the task is left
 *   null. Rejecting the whole call over a stale task id would throw away the
 *   fact we care most about.
 *
 * The flag it sets is PROVISIONAL. The signals behind it — the page hiding,
 * the runner unmounting — are also what a reload and a backgrounded tab look
 * like, so `reactivateIfAbandoned` clears it the moment the member comes back.
 * Read that function before changing this one: on its own, this endpoint would
 * doom any check-in the member reloaded.
 */
router.post("/sessions/:sessionId/abandon", async (req: Request, res: Response) => {
  const userId = requireMemberId(req, res);
  if (!userId) return;

  const sessionId = routeParam(req.params.sessionId);
  if (!sessionId || !isUuid(sessionId)) return res.status(400).json({ error: "Invalid assessment session." });

  const parsed = abandonSessionSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid assessment abandon request.", details: parsed.error.flatten() });
  }
  const taskDefinitionId = parsed.data.taskDefinitionId ?? null;

  try {
    const { rows } = await pool.query<{ id: string; abandon_task_id: string | null }>(`
      update public.cc_sessions
      set abandoned = true,
          abandon_task_id = coalesce(
            abandon_task_id,
            (
              select td.id
              from public.cc_task_definitions td
              where td.id = $3
                and td.is_active = true
            )
          )
      where id = $1::uuid
        and user_id = $2
        and completed_at is null
      returning id::text, abandon_task_id
    `, [sessionId, userId, taskDefinitionId]);

    if (!rows[0]) {
      // Either the session is not this member's, or it is already complete.
      // Both are a 404 to the caller: the runner has nothing different to do,
      // and distinguishing them would tell a caller whether a session id it
      // does not own exists.
      return res.status(404).json({ error: "Assessment session not found." });
    }

    const response: CognitiveAssessmentAbandonSessionResponse = {
      sessionId: rows[0].id,
      abandonTaskId: rows[0].abandon_task_id,
    };
    return res.json(response);
  } catch (error) {
    const handled = schemaMissingResponse(error, res);
    if (handled) return handled;
    console.error("[cognitive-assessment] Abandon session failed:", error);
    return res.status(500).json({ error: "Assessment session could not be updated." });
  }
});

router.get("/latest-report", async (req: Request, res: Response) => {
  const userId = req.user?.id;
  if (!userId) return res.json({ report: null });

  try {
    const sessions = await loadCompletedSessions(userId, 2);
    const latest = sessions[0];
    if (!latest) return res.json({ report: null });

    const previous = sessions[1]
      ? historyItem(sessions[1], Number(sessions[1].response_count ?? 0))
      : null;
    const responses = await loadResponses(latest.id);
    return res.json({
      report: buildReport(latest, responses, previous),
    });
  } catch (error) {
    const handled = schemaMissingResponse(error, res);
    if (handled) return handled;
    console.error("[cognitive-assessment] Latest report failed:", error);
    return res.status(500).json({ error: "Cognitive Assessment report could not be loaded." });
  }
});

router.get("/reports/:sessionId", async (req: Request, res: Response) => {
  const userId = req.user?.id;
  const sessionId = routeParam(req.params.sessionId);
  if (!userId || !sessionId || !isUuid(sessionId)) return res.json({ report: null });

  try {
    const session = await loadSession(userId, sessionId);
    if (!session) return res.json({ report: null });

    const previous = await loadPreviousSession(userId, session.completed_at);
    const responses = await loadResponses(session.id);
    return res.json({
      report: buildReport(session, responses, previous),
    });
  } catch (error) {
    const handled = schemaMissingResponse(error, res);
    if (handled) return handled;
    console.error("[cognitive-assessment] Report failed:", error);
    return res.status(500).json({ error: "Cognitive Assessment report could not be loaded." });
  }
});

function emptyHistoryResponse(asOfSessionId: string | null): CognitiveAssessmentHistoryResponse {
  return {
    asOfSessionId,
    history: [],
    historyInsights: [],
    trendPoints: [],
    domainTrends: [],
    domainTrendSeries: [],
    taskSignals: [],
    baselineBands: [],
    checkQuality: {
      status: "building",
      label: "No comparison yet",
      detail: "Complete a check to start tracking.",
      factors: [],
    },
    contextInsight: {
      tone: "building",
      label: "Context not saved",
      detail: "Mood, sleep, and daily function make comparisons clearer.",
      relatedSignals: [],
    },
  };
}

router.get("/history", async (req: Request, res: Response) => {
  const userId = req.user?.id;
  // `asOf` names the check to compute this payload as of. Absent means now.
  const asOf = routeParam(req.query.asOf as string | string[] | undefined);
  if (asOf && !isUuid(asOf)) return res.json(emptyHistoryResponse(null));
  if (!userId) return res.json(emptyHistoryResponse(asOf || null));

  try {
    // An `asOf` that names no completed check of this member's gets the empty
    // payload, not the latest window: answering a cut request with uncut data
    // is the bug this parameter exists to close.
    const cutSessionId = asOf ? await loadSessionCutId(userId, asOf) : null;
    if (asOf && !cutSessionId) return res.json(emptyHistoryResponse(null));

    // 24, not 12: the baseline bands need a wider window than the chart draws
    // before a deviation from a member's own range means anything. See
    // BAND_WINDOW and MIN_PRIORS_FOR_DIRECTION in
    // server/lib/cognitiveAssessmentTrends.ts — this limit is the ceiling on
    // both, and at 12 the directional bands could never be reached at all.
    const sessions = await loadCompletedSessions(userId, 24, cutSessionId);
    const responsesBySession = await loadResponsesForSessions(sessions.map((session) => session.id));
    const trends = buildCognitiveAssessmentTrendPayload(sessions, responsesBySession, ASSESSMENT_TASK_TOTAL);
    const response: CognitiveAssessmentHistoryResponse = {
      asOfSessionId: cutSessionId,
      history: sessions.map((session) => historyItem(session, Number(session.response_count ?? 0))),
      ...trends,
    };
    return res.json({
      ...response,
    });
  } catch (error) {
    const handled = schemaMissingResponse(error, res);
    if (handled) return handled;
    console.error("[cognitive-assessment] History failed:", error);
    return res.status(500).json({ error: "Cognitive Assessment history could not be loaded." });
  }
});

export default router;
