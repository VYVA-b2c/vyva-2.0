import { Router } from "express";
import type { Request, Response } from "express";
import { pool } from "../db.js";
import { createBrainCoachEngine } from "../lib/brainCoach/index.js";
import { requireActiveProfileId } from "../lib/profileAccess.js";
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
const MEMBER_SELF_ENROLLABLE_PROGRAMS = new Set(["memory_and_focus"]);

const accountUserIdOf = (req: Request): string =>
  (req as Request & { user?: { id: string } }).user!.id;

async function profileIdOf(req: Request, res: Response): Promise<string | null> {
  return requireActiveProfileId(accountUserIdOf(req), res);
}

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
    program_version: session.programVersion,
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
  const profileId = await profileIdOf(req, res);
  if (!profileId) return null;
  const session = await engine.storage.getSession(req.params.id!);
  if (!session || session.profileId !== profileId) {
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
  const conflict = /already bound|closed session|no active|requires a screen|does not support|not provisioned|until every program slot/i.test(message);
  if (!conflict) console.error("[brainCoach]", error);
  res.status(conflict ? 409 : 500).json({ error: conflict ? message : "Brain Coach request failed" });
}

/**
 * The signed-in member's active program. The only program exposed to a member
 * through self-enrollment is one present in both the engine definition and the
 * active database catalogue.
 */
router.get("/enrollment", async (req: Request, res: Response) => {
  try {
    const profileId = await profileIdOf(req, res);
    if (!profileId) return;
    const result = await pool.query(`
      select mp.id, mp.program_key, mp.program_version, mp.state, mp.sessions_completed, mp.started_at,
             p.name, p.sessions_week, p.session_target, p.minutes
        from public.bc_member_programs mp
        join public.bc_programs p on p.key = mp.program_key
       where mp.profile_id = $1 and mp.state = 'active' and p.is_active = true
       order by mp.started_at desc
       limit 1
    `, [profileId]);
    const row = result.rows[0];
    return res.json({
      enrollment: row ? {
        id: row.id,
        program_key: row.program_key,
        program_version: row.program_version,
        state: row.state,
        sessions_completed: row.sessions_completed,
        started_at: row.started_at,
        name: row.name,
        sessions_week: row.sessions_week,
        session_target: row.session_target,
        minutes: row.minutes,
      } : null,
    });
  } catch (error) {
    console.error("[brainCoach/enrollment]", error);
    return res.status(500).json({ error: "Could not load Brain Coach enrollment" });
  }
});

/**
 * Explicit self-enrollment. The active-row index makes concurrent retries
 * safe; a second active programme is reported as a conflict rather than
 * silently replacing the member's current programme.
 */
router.post("/enrollment", async (req: Request, res: Response) => {
  try {
    const profileId = await profileIdOf(req, res);
    if (!profileId) return;
    const { program_key: programKey } = req.body ?? {};
    if (typeof programKey !== "string" || !programKey.trim()) {
      return res.status(400).json({ error: "program_key is required" });
    }

    const normalizedProgramKey = programKey.trim();
    if (!MEMBER_SELF_ENROLLABLE_PROGRAMS.has(normalizedProgramKey)) {
      return res.status(404).json({ error: "Program not found" });
    }
    const program = engine.programs.find((candidate) => candidate.key === normalizedProgramKey);
    if (!program) return res.status(404).json({ error: "Program not found" });
    if (program.needsScreen) {
      const member = await engine.storage.getMemberContext(profileId);
      if (!member) return res.status(404).json({ error: "Member not found" });
      if (!member.hasScreen) {
        return res.status(409).json({ error: "This program currently requires a screen and touch controls" });
      }
    }

    const available = await pool.query(
      "select version from public.bc_programs where key = $1 and is_active = true",
      [program.key],
    );
    if (!available.rowCount || available.rows[0]?.version !== program.version) return res.status(404).json({ error: "Program version is not currently available" });

    const inserted = await pool.query(`
      insert into public.bc_member_programs (profile_id, program_key, program_version, state)
      values ($1, $2, $3, 'active')
      on conflict (profile_id) where state = 'active' do nothing
      returning id
    `, [profileId, program.key, program.version]);

    const current = await pool.query(`
      select mp.id, mp.program_key, mp.program_version, mp.state, mp.sessions_completed, mp.started_at,
             p.name, p.sessions_week, p.session_target, p.minutes
        from public.bc_member_programs mp
        join public.bc_programs p on p.key = mp.program_key
       where mp.profile_id = $1 and mp.state = 'active'
       order by mp.started_at desc
       limit 1
    `, [profileId]);
    const row = current.rows[0];
    if (!row) return res.status(404).json({ error: "Program is not currently available" });
    if (row.program_key !== program.key || row.program_version !== program.version) {
      return res.status(409).json({ error: "Another Brain Coach program or version is already active" });
    }

    return res.status(inserted.rowCount ? 201 : 200).json({
      enrollment: {
        id: row.id,
        program_key: row.program_key,
        program_version: row.program_version,
        state: row.state,
        sessions_completed: row.sessions_completed,
        started_at: row.started_at,
        name: row.name,
        sessions_week: row.sessions_week,
        session_target: row.session_target,
        minutes: row.minutes,
      },
    });
  } catch (error) {
    console.error("[brainCoach/enrollment]", error);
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
    const profileId = await profileIdOf(req, res);
    if (!profileId) return;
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

export default router;
