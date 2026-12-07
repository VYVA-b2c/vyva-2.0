import { practiceProgram, practiceRouter, requireVoicePractice, launchVoicePractice } from "./brainCoachPractice.js";
import { getActiveProfileContext } from "../lib/profileAccess.js";
import { isBrainCoachSelfAccess } from "../lib/brainCoachCaregiverAccess.js";
import { memberCoachFacts } from "../lib/brainCoach/studioFacts.js";
import { askStudioCoach, openStudioVoice, matchesVoiceBinding, productionCoachEnabled, voiceBinding } from "../lib/brainCoach/studioClient.js";
import { Router } from "express";
import type { Request, Response } from "express";
import { pool } from "../db.js";
import { createBrainCoachEngine } from "../lib/brainCoach/index.js";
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
const engine = createBrainCoachEngine(pool);
router.post("/voice-token", requireVoicePractice, launchVoicePractice);
router.use("/practice", practiceRouter);

const profileIdOf = (req: Request): string =>
  (req as Request & { user?: { id: string } }).user!.id;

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
  const session = await engine.storage.getSession(req.params.id!);
  if (!session || session.profileId !== profileIdOf(req)) {
    res.status(404).json({ error: "Session not found" });
    return null;
  }
  return session;
}

function fail(res: Response, error: unknown): void {
  const message = error instanceof Error ? error.message : "Brain Coach request failed";
  // The engine throws on caller mistakes (closed session, no enrollment, a
  // client_result_id bound elsewhere) and on genuine faults. Treat the known
  // caller mistakes as 409 so a client can tell them apart from a 500.
  const conflict = /already bound|closed session|no active|requires a screen|not provisioned|until every program slot/i.test(message);
  if (!conflict) console.error("[brainCoach]", error);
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
    const stepIndex = Number.parseInt(req.params.index!, 10);
    if (!Number.isInteger(stepIndex) || stepIndex < 0) {
      return res.status(400).json({ error: "step index must be a non-negative integer" });
    }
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

router.post("/sessions/:id/complete", async (req: Request, res: Response) => {
  try {
    const session = await ownedSession(req, res);
    if (!session) return undefined;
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
    const abandoned = await engine.sessionRunner.abandonSession(session.id);
    return res.json({ session: serializeSession(abandoned) });
  } catch (error) {
    return fail(res, error);
  }
});

async function selectedMember(accountId: string) {
  const member = await getActiveProfileContext(accountId);
  if (!member.profileId || member.needsProfileSetup || member.needsProfileSelection) return null;
  const self = isBrainCoachSelfAccess({
    actorUserId: accountId, targetUserId: member.profileId,
    activeProfileId: member.profileId, activeProfileRole: member.role,
  });
  return self ? member.profileId : null;
}

router.get("/studio-coach/status", async (req: Request, res: Response) => {
  res.setHeader("Cache-Control", "private, no-store");
  if (!productionCoachEnabled(process.env)) return res.json({ enabled: false });
  try {
    const profileId = await selectedMember(profileIdOf(req));
    return res.json(profileId ? { enabled: true, profileId, practiceProgram: practiceProgram(profileId, process.env) } : { enabled: false });
  } catch {
    return res.sendStatus(503);
  }
});

router.post("/studio-coach", async (req: Request, res: Response) => {
  res.setHeader("Cache-Control", "private, no-store");
  if (!productionCoachEnabled(process.env)) return res.sendStatus(404);
  const input = req.body;
  if (!input || typeof input !== "object" || Array.isArray(input)) return res.sendStatus(400);
  const { intent, output, sdp, binding } = input;
  const voice = intent === "voice" && typeof sdp === "string" && sdp.length <= 30000 && sdp.startsWith("v=0");
  if (!voice && (!["result", "programme"].includes(intent) || !["audio", "text", "facts"].includes(output))) return res.sendStatus(400);
  const keys = voice ? ["intent", "profileId", "sdp"] : ["intent", "profileId", "output", ...(output === "facts" ? ["binding"] : [])];
  if (Object.keys(input).some(key => !keys.includes(key))) return res.sendStatus(400);
  try {
    const accountId = profileIdOf(req);
    const profileId = await selectedMember(accountId);
    if (!profileId || input.profileId !== profileId) return res.sendStatus(403);
    const key = process.env.VYVA_BRAIN_COACH_PRODUCT_TOKEN!;
    if (voice) return res.json({ ...await openStudioVoice(process.env, sdp), binding: voiceBinding(key, accountId, profileId) });
    if (output === "facts" && !matchesVoiceBinding(binding, key, accountId, profileId)) return res.sendStatus(403);
    const facts = await memberCoachFacts(pool, profileId, intent);
    if (output === "facts") return res.json(facts);
    return res.json(await askStudioCoach(process.env, intent, facts, output));
  } catch {
    return res.status(503).json({ error: "Brain Coach is temporarily unavailable" });
  }
});

export default router;
