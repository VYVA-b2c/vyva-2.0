import { practiceProgram, practiceRouter, requireVoicePractice, launchVoicePractice } from "./brainCoachPractice.js";
import { Router } from "express";
import type { Request, Response } from "express";
import { createHash } from "node:crypto";
import { pool } from "../db.js";
import { createBrainCoachEngine } from "../lib/brainCoach/index.js";
import { VoiceSessions, VoiceSessionError } from "../lib/brainCoach/voiceSessions.js";
import { ingestMemberEvent, validateMemberEvent } from "../lib/brainCoach/dashboard/events.js";
import { getActiveProfileContext } from "../lib/profileAccess.js";
import type { JsonObject, SessionMode, SessionRecord, SessionStepResult } from "../lib/brainCoach/core/types.js";

/**
 * HTTP surface over the Brain Coach engine. Phase 2a deliberately shipped no
 * routes; these are the thinnest possible set.
 *
 * This layer validates, calls the engine and serialises. It contains no game
 * logic: if a route starts reasoning about faces or nodes, a scorer has leaked
 * upward. Authorisation is `requireUser` at the mount plus an ownership check
 * per session — there are no RLS policies, because `auth.uid()` is NULL in this
 * database and authorisation lives in Express, as migration 0120 established.
 */
const router = Router();
router.use("/practice", practiceRouter);
const engine = createBrainCoachEngine(pool);
const voiceSessions = new VoiceSessions(pool);
const MEMBER_SELF_ENROLLABLE_PROGRAMS = new Set(["memory_and_focus"]);

const profileIdOf = (req: Request): string =>
  (req as Request & { user?: { id: string } }).user!.id;

const VOICE_TRANSPORT_INSTRUCTIONS = "Read only the exact text supplied by VYVA. Do not add, judge, score, praise, correct, or choose questions.";

export function resolveBrainCoachVoiceLaunch(userId: string, env: NodeJS.ProcessEnv = process.env) {
  const allowed = new Set((env.VYVA_BRAIN_COACH_VOICE_PILOT_USER_IDS ?? "").split(",").map(value => value.trim()).filter(Boolean));
  if (!allowed.has(userId)) throw new VoiceSessionError(403, "Brain Coach voice pilot is not enabled for this member");
  const programKey = env.BRAIN_COACH_VOICE_PROGRAM_KEY?.trim();
  if (!programKey || !/^[a-zA-Z0-9_-]{1,100}$/.test(programKey)) throw new VoiceSessionError(503, "Brain Coach voice program is not configured");
  const provider = env.BRAIN_COACH_VOICE_PROVIDER?.trim().toLowerCase() || "stub";
  if (provider !== "openai" && provider !== "stub") throw new VoiceSessionError(503, "Brain Coach voice provider is invalid");
  return { provider, programKey } as const;
}

// Keep the existing transport outside the production Studio pilot.
router.post("/voice-token", (req, res, next) => {
  if (!practiceProgram(profileIdOf(req), process.env)) return next("route");
  return requireVoicePractice(req, res, next);
}, launchVoicePractice);

router.post("/voice-token", async (req: Request, res: Response) => {
  try {
    const userId = profileIdOf(req);
    const launch = resolveBrainCoachVoiceLaunch(userId);
    res.setHeader("cache-control", "no-store");
    if (launch.provider === "stub") return res.json({ provider: "stub", program_key: launch.programKey });
    const apiKey = process.env.OPENAI_API_KEY?.trim();
    if (!apiKey) throw new VoiceSessionError(503, "Brain Coach voice transport is not configured");
    const upstream = await fetch("https://api.openai.com/v1/realtime/client_secrets", {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
        "OpenAI-Safety-Identifier": createHash("sha256").update(userId).digest("hex"),
      },
      body: JSON.stringify({
        session: {
          type: "realtime",
          model: process.env.BRAIN_COACH_REALTIME_MODEL?.trim() || "gpt-realtime-2.1-mini",
          instructions: VOICE_TRANSPORT_INSTRUCTIONS,
          audio: {
            input: {
              transcription: { model: "gpt-4o-mini-transcribe" },
              turn_detection: { type: "server_vad", create_response: false, interrupt_response: false },
            },
            output: { voice: process.env.BRAIN_COACH_REALTIME_VOICE?.trim() || "marin" },
          },
        },
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const data = await upstream.json() as { value?:string; expires_at?:number };
    if (!upstream.ok || !data.value) throw new VoiceSessionError(502, "Brain Coach voice transport is unavailable");
    return res.json({ provider: "openai", program_key: launch.programKey, value: data.value, expires_at: data.expires_at });
  } catch (error) {
    return fail(res, error);
  }
});

function isSessionMode(value: unknown): value is SessionMode {
  return value === "screen" || value === "voice";
}

/**
 * Answer keys the client does not need in order to render the activity.
 * `matches_rule` is precomputed per filler item for the server's scorer; the
 * member sees a shape and applies the rule themselves. Stripping it is defence
 * in depth rather than a guarantee — content the client must draw is content a
 * determined client can read — but there is no reason to post the answers to
 * the browser and then grade them.
 */
function redactPayload(activityKey: string, payload: JsonObject | null | undefined): JsonObject | null {
  if (!payload) return null;
  if (activityKey === "dual_task_walk") {
    return { start_number: payload.start_number, symbol_stream: payload.symbol_stream,
      answer_count: Array.isArray(payload.expected_answers) ? payload.expected_answers.length : 0 };
  }
  if (activityKey !== "remember_later") return payload;
  const filler = payload.filler_stream;
  if (!Array.isArray(filler)) return payload;
  return {
    ...payload,
    filler_stream: filler.map((entry) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) return entry;
      const { matches_rule: _omitted, ...rest } = entry as Record<string, unknown>;
      return rest;
    }),
  };
}

function serializeSession(session: SessionRecord) {
  return {
    id: session.id,
    program_key: session.programKey,
    mode: session.mode,
    language: session.language,
    client_result_id: session.clientResultId,
    started_at: session.startedAt.toISOString(),
    completed_at: session.completedAt?.toISOString() ?? null,
    abandoned: session.abandoned,
  };
}

function serializeStep(result: SessionStepResult | null) {
  if (!result) return null;
  const { step, plan, assets } = result;
  return {
    step_index: step.stepIndex,
    activity_key: step.activityKey,
    area: step.area,
    level: step.level,
    params: plan.params,
    completed: step.completed,
    content: plan.contentItem
      ? {
        id: plan.contentItem.id,
        content_version: plan.contentItem.contentVersion,
        language: plan.contentItem.language,
        payload: redactPayload(step.activityKey, plan.contentItem.payload),
      }
      : null,
    // A payload names its assets by id, so these are what the client has to
    // render. `labels` carries the name in every language the asset has, which
    // is not a leak: the member is shown the pairing during the study phase,
    // and the scorer still checks a pick against the pairing it served.
    assets: assets.map((asset) => ({
      id: asset.id,
      kind: asset.kind,
      attributes: asset.attributes,
      labels: asset.labels,
    })),
  };
}

/** 404 rather than 403: whether a session exists is not the caller's business. */
async function ownedSession(req: Request, res: Response): Promise<SessionRecord | null> {
  const session = await engine.storage.getSession(String(req.params.id));
  if (!session || session.profileId !== profileIdOf(req)) {
    res.status(404).json({ error: "Session not found" });
    return null;
  }
  return session;
}

function fail(res: Response, error: unknown): void {
  if (error instanceof VoiceSessionError) { res.status(error.status).json({error:error.message}); return; }
  const message = error instanceof Error ? error.message : "Brain Coach request failed";
  // The engine throws on caller mistakes (closed session, no enrollment, a
  // client_result_id bound elsewhere) and on genuine faults. Treat the known
  // caller mistakes as 409 so a client can tell them apart from a 500.
  const conflict = /already bound|closed session|no active|requires a screen|not provisioned|until every program slot/i.test(message);
  if (!conflict) console.error("[brainCoach] request failed");
  res.status(conflict ? 409 : 500).json({ error: conflict ? message : "Brain Coach request failed" });
}

type EnrollmentRow = {
  id: string;
  program_key: string;
  state: string;
  sessions_completed: number;
  started_at: Date | string;
  name: string;
  sessions_week: number;
  session_target: number | null;
  minutes: number;
};

function serializeEnrollment(row: EnrollmentRow | undefined) {
  return row ? {
    id: row.id,
    program_key: row.program_key,
    state: row.state,
    sessions_completed: row.sessions_completed,
    started_at: row.started_at,
    name: row.name,
    sessions_week: row.sessions_week,
    session_target: row.session_target,
    minutes: row.minutes,
  } : null;
}

async function selfEnrollmentProfile(req: Request) {
  const accountUserId = profileIdOf(req);
  const context = await getActiveProfileContext(accountUserId);
  const selfEnrollable = Boolean(
    context.profileId === accountUserId &&
    !context.needsProfileSetup &&
    !context.needsProfileSelection &&
    (context.role === "elder" || context.role === null),
  );
  return { accountUserId, profileId: context.profileId, selfEnrollable };
}

async function activeEnrollment(profileId: string): Promise<EnrollmentRow | undefined> {
  const result = await pool.query<EnrollmentRow>(`
    select mp.id, mp.program_key, mp.state, mp.sessions_completed, mp.started_at,
           p.name, p.sessions_week, p.session_target, p.minutes
      from public.bc_member_programs mp
      join public.bc_programs p on p.key = mp.program_key
     where mp.profile_id = $1 and mp.state = 'active' and p.is_active = true
     order by mp.started_at desc
     limit 1
  `, [profileId]);
  return result.rows[0];
}

router.get("/enrollment", async (req: Request, res: Response) => {
  try {
    const context = await selfEnrollmentProfile(req);
    if (!context.selfEnrollable || !context.profileId) {
      return res.json({ enrollment: null, self_enrollable: false });
    }
    return res.json({
      enrollment: serializeEnrollment(await activeEnrollment(context.profileId)),
      self_enrollable: true,
    });
  } catch {
    return res.status(500).json({ error: "Could not load Brain Coach enrollment" });
  }
});

router.post("/enrollment", async (req: Request, res: Response) => {
  try {
    const context = await selfEnrollmentProfile(req);
    if (!context.selfEnrollable || !context.profileId) {
      return res.status(403).json({ error: "Brain Coach self-enrollment is available only for your own profile" });
    }

    const programKey = typeof req.body?.program_key === "string" ? req.body.program_key.trim() : "";
    if (!programKey) return res.status(400).json({ error: "program_key is required" });
    if (!MEMBER_SELF_ENROLLABLE_PROGRAMS.has(programKey)) {
      return res.status(404).json({ error: "Program not found" });
    }

    const program = engine.programs.find((candidate) => candidate.key === programKey);
    if (!program) return res.status(404).json({ error: "Program not found" });
    const member = await engine.storage.getMemberContext(context.profileId);
    if (!member) return res.status(404).json({ error: "Member not found" });
    if (program.needsScreen && !member.hasScreen) {
      return res.status(409).json({ error: "This program currently requires a screen and touch controls" });
    }

    const available = await pool.query(
      "select 1 from public.bc_programs where key=$1 and is_active=true",
      [program.key],
    );
    if (!available.rowCount) return res.status(404).json({ error: "Program is not currently available" });

    const inserted = await pool.query(`
      insert into public.bc_member_programs (profile_id, program_key, state, assigned_by)
      values ($1, $2, 'active', $1)
      on conflict (profile_id) where state = 'active' do nothing
      returning id
    `, [context.profileId, program.key]);
    const current = await activeEnrollment(context.profileId);
    if (!current) return res.status(404).json({ error: "Program is not currently available" });
    if (current.program_key !== program.key) {
      return res.status(409).json({ error: "Another Brain Coach program is already active" });
    }

    return res.status(inserted.rowCount ? 201 : 200).json({
      enrollment: serializeEnrollment(current),
      self_enrollable: true,
    });
  } catch {
    return res.status(500).json({ error: "Could not enroll in Brain Coach program" });
  }
});

/**
 * Start, or resume. A retry carrying the same `client_result_id` returns the
 * existing session as a success — the storage layer resolves the unique-index
 * conflict — because a dropped connection must not surface to the member as an
 * error.
 */
router.post("/sessions", async (req: Request, res: Response) => {
  try {
    const profileId = profileIdOf(req);
    const { program_key: programKey, mode, client_result_id: clientResultId } = req.body ?? {};
    if (typeof programKey !== "string" || !programKey.trim()) {
      return res.status(400).json({ error: "program_key is required" });
    }
    if (!isSessionMode(mode)) return res.status(400).json({ error: "mode must be screen or voice" });
    if (typeof clientResultId !== "string" || !clientResultId.trim()) {
      return res.status(400).json({ error: "client_result_id is required" });
    }
    if (mode === "voice") return res.json(await voiceSessions.start(profileId,req.body));
    const program = engine.programs.find((candidate) => candidate.key === programKey);
    if (!program) return res.status(404).json({ error: "Program not found" });

    const member = await engine.storage.getMemberContext(profileId);
    if (!member) return res.status(404).json({ error: "Member not found" });

    const started = await engine.sessionRunner.startSession(member, program, mode, clientResultId.trim());
    return res.json({ session: serializeSession(started.session), step: serializeStep(started.currentStep) });
  } catch (error) {
    return fail(res, error);
  }
});

/** Current state, for a client that reconnects mid-session. */
router.get("/sessions/:id", async (req: Request, res: Response) => {
  try {
    const session = await ownedSession(req, res);
    if (!session) return undefined;
    const steps = await engine.storage.listSessionSteps(session.id);
    return res.json({
      session: serializeSession(session),
      steps: steps.map((step) => ({
        step_index: step.stepIndex,
        activity_key: step.activityKey,
        area: step.area,
        level: step.level,
        completed: step.completed,
        accuracy_pct: step.accuracyPct,
      })),
    });
  } catch (error) {
    return fail(res, error);
  }
});

/**
 * Record one step. `raw_response` is the member's answer in that activity's
 * contract — the trace, not a verdict. Accuracy is computed server-side from
 * the content item that was served; anything accuracy-shaped in the body is
 * ignored.
 */
router.post("/sessions/:id/steps/:index", async (req: Request, res: Response) => {
  try {
    const session = await ownedSession(req, res);
    if (!session) return undefined;
    const stepIndex = /^\d+$/.test(String(req.params.index)) ? Number(req.params.index) : NaN;
    if (!Number.isInteger(stepIndex) || stepIndex < 0) {
      return res.status(400).json({ error: "step index must be a non-negative integer" });
    }
    if (session.mode === "voice") return res.json(await voiceSessions.record(profileIdOf(req),session.id,stepIndex,req.body,false));
    const rawResponse = (req.body ?? {}).raw_response;
    if (rawResponse === undefined) return res.status(400).json({ error: "raw_response is required" });

    const recorded = await engine.sessionRunner.recordStep(session.id, stepIndex, rawResponse);
    return res.json({
      session: serializeSession(recorded.session),
      recorded_step: {
        step_index: recorded.recordedStep.stepIndex,
        activity_key: recorded.recordedStep.activityKey,
        accuracy_pct: recorded.recordedStep.accuracyPct,
        completed: recorded.recordedStep.completed,
      },
      next_step: serializeStep(recorded.nextStep),
    });
  } catch (error) {
    return fail(res, error);
  }
});

/**
 * Stage evidence from the voice client (listening, answering, disconnect,
 * reconnect, transcription failure) for the operations dashboard. Idempotent
 * on `client_event_id`; carries no transcript or answer content.
 */
router.post("/sessions/:id/events", async (req: Request, res: Response) => {
  try {
    const session = await ownedSession(req, res);
    if (!session) return undefined;
    const ev = validateMemberEvent(req.body);
    if ("error" in ev) return res.status(400).json({ error: ev.error });
    const outcome = await ingestMemberEvent(pool, profileIdOf(req), session.id, ev);
    if (outcome === "not_found") return res.status(404).json({ error: "Session not found" });
    if (outcome === "closed") return res.status(409).json({ error: "Session is closed" });
    return res.status(202).json({ accepted: true, duplicate: outcome === "duplicate" });
  } catch (error) {
    return fail(res, error);
  }
});

/**
 * A response that could not be confirmed. The member client may report that it
 * is awaiting review, was skipped, or hit a technical failure; it can never
 * report `confirmed` — the server scores. Idempotent per (step, detail_key).
 */
router.post("/sessions/:id/steps/:index/details", async (req: Request, res: Response) => {
  try {
    const session = await ownedSession(req, res);
    if (!session) return undefined;
    if (session.mode === "voice") return res.json(await voiceSessions.record(profileIdOf(req),session.id,/^\d+$/.test(String(req.params.index)) ? Number(req.params.index) : NaN,req.body,true));
    const b = req.body ?? {};
    const status = b.status;
    if (!["pending_review", "skipped", "technical_failure"].includes(status)) return res.status(400).json({ error: "status must be pending_review, skipped or technical_failure" });
    const detailKey = typeof b.detail_key === "string" ? b.detail_key.trim() : "";
    if (!/^[a-z0-9_]{1,40}$/.test(detailKey)) return res.status(400).json({ error: "detail_key is invalid" });
    const max = Number(b.max_points);
    if (!(max > 0 && max <= 20)) return res.status(400).json({ error: "max_points must be between 0 and 20" });
    const step = await engine.storage.getSessionStep(session.id, Number(req.params.index));
    if (!step) return res.status(404).json({ error: "Step not found" });
    const kind = ["independent_first", "repeat", "assisted"].includes(b.attempt_kind) ? b.attempt_kind : "independent_first";
    const reason = typeof b.failure_reason === "string" ? b.failure_reason.slice(0, 60).replace(/[^\w ._-]/g, "") : null;
    await pool.query(`select public.bc_record_step_detail($1::uuid, $2, $3, 0, $4, $5, $6, $7, $8)`,
      [step.id, detailKey, status, max, b.hint_used === true, kind, session.mode, reason]);
    return res.status(202).json({ accepted: true });
  } catch (error) {
    return fail(res, error);
  }
});

router.post("/sessions/:id/complete", async (req: Request, res: Response) => {
  try {
    const session = await ownedSession(req, res);
    if (!session) return undefined;
    if (session.mode === "voice") return res.json(await voiceSessions.close(profileIdOf(req),session.id,true));
    const completed = await engine.sessionRunner.completeSession(session.id);
    return res.json({ session: serializeSession(completed) });
  } catch (error) {
    return fail(res, error);
  }
});

router.post("/sessions/:id/abandon", async (req: Request, res: Response) => {
  try {
    const session = await ownedSession(req, res);
    if (!session) return undefined;
    if (session.mode === "voice") return res.json(await voiceSessions.close(profileIdOf(req),session.id,false));
    const abandoned = await engine.sessionRunner.abandonSession(session.id);
    return res.json({ session: serializeSession(abandoned) });
  } catch (error) {
    return fail(res, error);
  }
});

export default router;
