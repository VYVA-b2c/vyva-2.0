import { Router } from "express";
import type { Request, Response } from "express";
import { z } from "zod";
import { pool } from "../db.js";
import { createBrainCoachEngine } from "../lib/brainCoach/index.js";
import { VoiceSessions, VoiceSessionError } from "../lib/brainCoach/voiceSessions.js";
import { previewBrainCoachAssignment } from "../lib/brainCoach/assignmentEligibility.js";
import {
  activateBrainCoachAssignment,
  BrainCoachAssignmentVersionError,
  listBrainCoachAssignmentVersions,
  rollbackBrainCoachAssignment,
} from "../lib/brainCoach/assignmentVersions.js";
import { ingestMemberEvent, validateMemberEvent } from "../lib/brainCoach/dashboard/events.js";
import type { JsonObject, SessionMode, SessionRecord, SessionStepResult } from "../lib/brainCoach/core/types.js";
import { brainCoachAssignmentIntentSchema } from "../../shared/brainCoachAssignment.js";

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
const engine = createBrainCoachEngine(pool);
const voiceSessions = new VoiceSessions(pool);

const profileIdOf = (req: Request): string =>
  (req as Request & { user?: { id: string } }).user!.id;

const assignmentPreviewSchema = z.object({ intent: brainCoachAssignmentIntentSchema }).strict();
const assignmentActivationSchema = z.object({
  intent: brainCoachAssignmentIntentSchema,
  acknowledgeAmber: z.boolean().optional().default(false),
}).strict();
const assignmentRollbackSchema = z.object({ acknowledgeAmber: z.boolean().optional().default(false) }).strict();

export function resolveBrainCoachVoiceLaunch(userId: string, env: NodeJS.ProcessEnv = process.env) {
  if (!isBrainCoachVoicePilotMember(userId, env)) throw new VoiceSessionError(403, "Brain Coach voice pilot is not enabled for this member");
  const programKey = env.BRAIN_COACH_VOICE_PROGRAM_KEY?.trim();
  if (!programKey || !/^[a-zA-Z0-9_-]{1,100}$/.test(programKey)) throw new VoiceSessionError(503, "Brain Coach voice program is not configured");
  const provider = env.BRAIN_COACH_VOICE_PROVIDER?.trim().toLowerCase() || "stub";
  if (provider !== "studio" && provider !== "stub") throw new VoiceSessionError(503, "Brain Coach voice provider is invalid");
  return { provider, programKey } as const;
}

export function isBrainCoachVoicePilotMember(userId: string, env: NodeJS.ProcessEnv = process.env) {
  const allowed = new Set((env.VYVA_BRAIN_COACH_VOICE_PILOT_USER_IDS ?? "").split(",").map(value => value.trim()).filter(Boolean));
  return allowed.has(userId);
}

function assignmentUsesVoice(intent: { modePolicy: string }) {
  return intent.modePolicy === "voice" || intent.modePolicy === "either";
}

async function resolvedVoiceProgram(userId: string) {
  const launch = resolveBrainCoachVoiceLaunch(userId);
  const assignments = await listBrainCoachAssignmentVersions(pool, userId);
  const currentAssignment = assignments.find((entry) => entry.state === "active" || entry.state === "paused");
  if (currentAssignment?.state === "paused") throw new VoiceSessionError(409, "Brain Coach practice is paused");
  if (currentAssignment && !currentAssignment.programs.voice) {
    throw new VoiceSessionError(409, "Voice is not enabled in the current Brain Coach plan");
  }
  return { provider: launch.provider, programKey: currentAssignment?.programs.voice ?? launch.programKey };
}

router.post("/voice-token", async (req: Request, res: Response) => {
  try {
    const userId = profileIdOf(req);
    const launch = await resolvedVoiceProgram(userId);
    res.setHeader("cache-control", "no-store");
    return res.json({ provider: launch.provider, program_key: launch.programKey });
  } catch (error) {
    return fail(res, error);
  }
});

router.post("/voice-offer", async (req: Request, res: Response) => {
  try {
    const launch = await resolvedVoiceProgram(profileIdOf(req));
    if (launch.provider !== "studio") throw new VoiceSessionError(409, "Studio Brain Coach voice is not enabled");
    if (process.env.NODE_ENV === "production" && process.env.VERCEL_ENV !== "preview") {
      throw new VoiceSessionError(403, "Studio Brain Coach is restricted to Development preview");
    }
    const sdp = typeof req.body?.sdp === "string" ? req.body.sdp : "";
    if (!sdp.startsWith("v=0") || sdp.length > 30_000) throw new VoiceSessionError(400, "Invalid voice offer");
    const endpointValue = process.env.VYVA_STUDIO_PRODUCT_COACH_URL?.trim();
    const token = process.env.VYVA_STUDIO_B2C_TOKEN?.trim();
    if (!endpointValue || !token || token.length < 32) throw new VoiceSessionError(503, "Studio Brain Coach is not configured");
    let endpoint: URL;
    try { endpoint = new URL(endpointValue); } catch { throw new VoiceSessionError(503, "Studio Brain Coach endpoint is invalid"); }
    if (endpoint.protocol !== "https:") throw new VoiceSessionError(503, "Studio Brain Coach endpoint must use HTTPS");
    const upstreamEndpoint = new URL(endpoint);
    let previewCookie: string | null = null;
    if (endpoint.searchParams.has("_vercel_share")) {
      if (!endpoint.hostname.endsWith(".vercel.app")) throw new VoiceSessionError(503, "Studio Brain Coach share link is invalid");
      const gate = await fetch(endpoint, {
        method: "GET",
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
      });
      const location = gate.headers.get("location");
      const cookie = (gate.headers.get("set-cookie") ?? "").split(";", 1)[0]?.trim() ?? "";
      const redirected = location ? new URL(location, endpoint) : null;
      if (gate.status !== 307 || redirected?.origin !== endpoint.origin || redirected.pathname !== endpoint.pathname
          || !/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+=[^;\r\n]+$/.test(cookie)) {
        throw new VoiceSessionError(502, "Studio Brain Coach preview access is unavailable");
      }
      previewCookie = cookie;
      upstreamEndpoint.searchParams.delete("_vercel_share");
    }
    const upstream = await fetch(upstreamEndpoint, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        "x-vyva-product": "b2c",
        ...(previewCookie ? { cookie: previewCookie } : {}),
      },
      body: JSON.stringify({ intent: "voice", sdp, program_key: launch.programKey }),
      signal: AbortSignal.timeout(22_000),
    });
    const data = await upstream.json().catch(() => null) as { sdp?:unknown; agent?:unknown; version?:unknown; model?:unknown; voice?:unknown } | null;
    if (!upstream.ok || typeof data?.sdp !== "string" || !data.sdp.startsWith("v=0")) {
      // Keep diagnostics content-free. The upstream response may eventually
      // contain provider details, so log only the HTTP/result shape needed to
      // distinguish authentication, runtime and malformed-SDP failures.
      console.warn("[brainCoach/voice-offer] Studio upstream rejected offer", {
        upstreamHost: upstreamEndpoint.hostname,
        upstreamPath: upstreamEndpoint.pathname,
        status: upstream.status,
        contentType: upstream.headers.get("content-type")?.split(";", 1)[0] ?? null,
        hasValidSdp: typeof data?.sdp === "string" && data.sdp.startsWith("v=0"),
      });
      throw new VoiceSessionError(502, "Studio Brain Coach voice is unavailable");
    }
    res.setHeader("cache-control", "no-store");
    return res.json({
      sdp: data.sdp,
      agent: typeof data.agent === "string" ? data.agent : "vyva-brain-coach",
      version: typeof data.version === "number" ? data.version : null,
      model: typeof data.model === "string" ? data.model : null,
      voice: typeof data.voice === "string" ? data.voice : null,
    });
  } catch (error) {
    return fail(res, error);
  }
});

router.post("/assignments/preview", async (req: Request, res: Response) => {
  const parsed = assignmentPreviewSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Brain Coach assignment is invalid", details: parsed.error.flatten() });
  if (assignmentUsesVoice(parsed.data.intent) && !isBrainCoachVoicePilotMember(profileIdOf(req))) {
    return res.status(403).json({ error: "Voice practice is currently available only to the controlled pilot" });
  }
  try {
    res.setHeader("cache-control", "no-store");
    return res.json({ preview: await previewBrainCoachAssignment(pool, parsed.data.intent) });
  } catch (error) {
    console.error("[brainCoach] assignment preview failed");
    return res.status(503).json({ error: "Brain Coach assignment eligibility could not be checked" });
  }
});

router.get("/assignments", async (req: Request, res: Response) => {
  try {
    res.setHeader("cache-control", "no-store");
    const assignments = await listBrainCoachAssignmentVersions(pool, profileIdOf(req));
    return res.json({ assignments });
  } catch (error) {
    console.error("[brainCoach] assignment history failed");
    return res.status(500).json({ error: "Brain Coach assignment history could not be loaded" });
  }
});

router.get("/assignments/current", async (req: Request, res: Response) => {
  try {
    res.setHeader("cache-control", "no-store");
    const assignments = await listBrainCoachAssignmentVersions(pool, profileIdOf(req));
    return res.json({ assignment: assignments.find((entry) => entry.state === "active" || entry.state === "paused") ?? null });
  } catch (error) {
    console.error("[brainCoach] current assignment failed");
    return res.status(500).json({ error: "Current Brain Coach assignment could not be loaded" });
  }
});

router.post("/assignments/activate", async (req: Request, res: Response) => {
  const parsed = assignmentActivationSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Brain Coach assignment is invalid", details: parsed.error.flatten() });
  if (assignmentUsesVoice(parsed.data.intent) && !isBrainCoachVoicePilotMember(profileIdOf(req))) {
    return res.status(403).json({ error: "Voice practice is currently available only to the controlled pilot" });
  }
  try {
    const userId = profileIdOf(req);
    const result = await activateBrainCoachAssignment(pool, {
      profileId: userId,
      actorUserId: userId,
      intent: parsed.data.intent,
      acknowledgeAmber: parsed.data.acknowledgeAmber,
    });
    return res.status(201).json(result);
  } catch (error) {
    if (error instanceof BrainCoachAssignmentVersionError) {
      return res.status(error.status).json({ error: error.message, preview: error.preview });
    }
    console.error("[brainCoach] assignment activation failed");
    return res.status(500).json({ error: "Brain Coach assignment could not be activated" });
  }
});

router.post("/assignments/:assignmentId/rollback", async (req: Request, res: Response) => {
  const parsed = assignmentRollbackSchema.safeParse(req.body ?? {});
  if (!parsed.success || !z.string().uuid().safeParse(req.params.assignmentId).success) {
    return res.status(400).json({ error: "Brain Coach rollback request is invalid" });
  }
  try {
    const userId = profileIdOf(req);
    const history = await listBrainCoachAssignmentVersions(pool, userId);
    const target = history.find((entry) => entry.assignmentId === String(req.params.assignmentId));
    if (target && assignmentUsesVoice(target.intent) && !isBrainCoachVoicePilotMember(userId)) {
      return res.status(403).json({ error: "Voice practice is currently available only to the controlled pilot" });
    }
    return res.json(await rollbackBrainCoachAssignment(pool, {
      profileId: userId,
      actorUserId: userId,
      assignmentId: String(req.params.assignmentId),
      acknowledgeAmber: parsed.data.acknowledgeAmber,
    }));
  } catch (error) {
    if (error instanceof BrainCoachAssignmentVersionError) {
      return res.status(error.status).json({ error: error.message, preview: error.preview });
    }
    console.error("[brainCoach] assignment rollback failed");
    return res.status(500).json({ error: "Brain Coach assignment could not be restored" });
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
  if (!conflict) console.error("[brainCoach] request failed", error instanceof Error ? error.message : error);
  res.status(conflict ? 409 : 500).json({ error: conflict ? message : "Brain Coach request failed" });
}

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
    if (mode === "voice") {
      const launch = await resolvedVoiceProgram(profileId);
      if (programKey !== launch.programKey) {
        throw new VoiceSessionError(409, "Voice program is not the current Brain Coach assignment");
      }
      return res.json(await voiceSessions.start(profileId,req.body));
    }
    const program = engine.programs.find((candidate) => candidate.key === programKey)
      ?? await engine.storage.getProgramDefinition(programKey);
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
