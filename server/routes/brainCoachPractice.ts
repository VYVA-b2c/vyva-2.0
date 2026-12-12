import { Router, type Request, type Response, type RequestHandler } from "express";
import { pool } from "../db.js";
import { getActiveProfileContext } from "../lib/profileAccess.js";
import { isBrainCoachSelfAccess } from "../lib/brainCoachCaregiverAccess.js";
import { openStudioVoice, productionCoachEnabled } from "../lib/brainCoach/studioClient.js";
import { VoiceSessions, VoiceSessionError } from "../lib/brainCoach/voiceSessions.js";
import { ingestMemberEvent, validateMemberEvent } from "../lib/brainCoach/dashboard/events.js";

const PROGRAM_KEY = /^[a-zA-Z0-9_-]{1,100}$/;

/**
 * An operator cap, not a product limit. The allowlist is read from an
 * environment variable on every request, so a malformed value must not be able
 * to put an unbounded array into the /status payload.
 */
const MAX_PRACTICE_PROGRAMS = 20;

/**
 * The practice programmes this member may start.
 *
 * `BRAIN_COACH_VOICE_PROGRAM_KEYS` is a comma-separated allowlist.
 * `BRAIN_COACH_VOICE_PROGRAM_KEY` is the single-key fallback and is consulted
 * **only when the plural variable is genuinely undefined**, so a deployment
 * that sets only the singular name behaves exactly as before.
 *
 * Once the plural variable is defined it is the whole answer, even when its
 * value is blank or junk. Falling back on a blank plural value would mean an
 * operator who clears the allowlist to close practice down silently reopens
 * whatever the legacy singular variable still names — the opposite of what
 * clearing it looks like. So blank, whitespace-only and wholly malformed
 * plural values all yield an empty list, and an empty list is a 403 at every
 * call site. A single malformed entry is dropped without disabling the valid
 * ones beside it.
 *
 * Every other gate is unchanged and still required: production coach enabled,
 * the provider, and the member's presence in the pilot allowlist. The order of
 * those checks is deliberate — the programme list is never even parsed for a
 * member who is not in the pilot.
 */
export function practicePrograms(profileId: string, env: NodeJS.ProcessEnv): string[] {
  if (!profileId) return [];
  const members = (env.VYVA_BRAIN_COACH_VOICE_PILOT_USER_IDS ?? "").split(",").map(id => id.trim());
  if (!productionCoachEnabled(env) || env.BRAIN_COACH_VOICE_PROVIDER !== "openai" ||
      !members.includes(profileId)) return [];
  // Defined-ness, not truthiness: `BRAIN_COACH_VOICE_PROGRAM_KEYS=""` must not
  // reach the singular variable.
  const configured = env.BRAIN_COACH_VOICE_PROGRAM_KEYS !== undefined
    ? env.BRAIN_COACH_VOICE_PROGRAM_KEYS
    : (env.BRAIN_COACH_VOICE_PROGRAM_KEY ?? "");
  const keys: string[] = [];
  for (const entry of configured.split(",")) {
    if (keys.length >= MAX_PRACTICE_PROGRAMS) break;
    const key = entry.trim();
    if (PROGRAM_KEY.test(key) && !keys.includes(key)) keys.push(key);
  }
  return keys;
}

/**
 * The member's default programme: the first allowlisted key. Callers that only
 * need to know whether practice is available at all still read this.
 */
export function practiceProgram(profileId: string, env: NodeJS.ProcessEnv): string | undefined {
  return practicePrograms(profileId, env)[0];
}

/** A requested programme key is honoured only if the allowlist carries it. */
function allowedProgram(res: Response, requested: unknown): string | null {
  const allowed = (res.locals.practicePrograms ?? []) as string[];
  if (requested == null) {
    const enrolled = res.locals.practiceProgram;
    return typeof enrolled === "string" && allowed.includes(enrolled)
      ? enrolled
      : allowed[0] ?? null;
  }
  return typeof requested === "string" && allowed.includes(requested) ? requested : null;
}

const sessions = new VoiceSessions(pool);
export const practiceRouter = Router();

export const requireVoicePractice: RequestHandler = async (req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  const accountId = (req as Request & { user: { id: string } }).user.id;
  const programs = practicePrograms(accountId, process.env);
  if (!programs.length) return res.sendStatus(403);
  try {
    const member = await getActiveProfileContext(accountId);
    if (!member.profileId || member.profileId !== accountId || member.needsProfileSetup || member.needsProfileSelection ||
        !isBrainCoachSelfAccess({ actorUserId: accountId, targetUserId: member.profileId, activeProfileId: member.profileId, activeProfileRole: member.role })) {
      return res.sendStatus(403);
    }
    const active = await pool.query<{ program_key: string }>(
      `select program_key
         from public.bc_member_programs
        where profile_id = $1
          and state = 'active'
          and program_key = any($2::text[])
        order by started_at desc, id desc
        limit 1`,
      [member.profileId, programs],
    );
    res.locals.practiceProfile = member.profileId;
    res.locals.practicePrograms = programs;
    res.locals.practiceProgram = active.rows[0]?.program_key ?? programs[0];
    next();
  } catch { return res.sendStatus(503); }
};

practiceRouter.get("/status", (req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  const accountId = (req as Request & { user: { id: string } }).user.id;
  if (!practiceProgram(accountId, process.env)) return res.json({ enabled: false });
  next();
}, requireVoicePractice, (_req, res) => res.json({
  // practiceProgram stays the member's default key so an older client that
  // reads only that field is unaffected; practicePrograms is additive.
  enabled: true, profileId: res.locals.practiceProfile, practiceProgram: res.locals.practiceProgram,
  practicePrograms: res.locals.practicePrograms,
}));

practiceRouter.use(requireVoicePractice);

function handle(error: unknown, res: Response) {
  if (error instanceof VoiceSessionError) return res.status(error.status).json({ error: error.message });
  return res.status(503).json({ error: "Voice practice is unavailable." });
}

export const launchVoicePractice: RequestHandler = (req, res) => {
  if (req.body?.profileId != null && req.body.profileId !== res.locals.practiceProfile) return res.sendStatus(403);
  // An omitted program_key keeps the previous behaviour exactly: the default
  // key. A named one must be on the member's allowlist, so a client cannot
  // launch a programme the deployment has not permitted.
  const program = allowedProgram(res, req.body?.program_key);
  if (!program) return res.sendStatus(403);
  return res.json({ provider: "studio", program_key: program, profile_id: res.locals.practiceProfile });
};

practiceRouter.post("/offer", async (req, res) => {
  if (req.body?.profileId !== res.locals.practiceProfile) return res.sendStatus(403);
  const sdp = req.body?.sdp;
  if (typeof sdp !== "string" || !sdp.startsWith("v=0") || sdp.length > 30000) return res.sendStatus(400);
  try {
    const reply = await openStudioVoice(process.env, sdp);
    return res.json({ sdp: reply.sdp });
  } catch (error) { return handle(error, res); }
});

practiceRouter.post("/sessions", async (req, res) => {
  // The session gate: the body must name a programme on the member's
  // allowlist. An absent or unlisted key is refused, as before.
  const requested = req.body?.program_key;
  if (requested == null || allowedProgram(res, requested) === null) return res.sendStatus(403);
  const profile = res.locals.practiceProfile;
  const synthetic = (process.env.BRAIN_COACH_VOICE_QA_USER_IDS ?? "").split(",").some(id => id.trim() === profile);
  try { return res.json(await sessions.start(profile, req.body, synthetic)); }
  catch (error) { return handle(error, res); }
});

practiceRouter.param("id", (_req, res, next, id: string) => {
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) return res.sendStatus(400);
  next();
});

practiceRouter.post("/sessions/:id/events", async (req, res) => {
  const event = validateMemberEvent(req.body);
  if ("error" in event) return res.status(400).json({ error: event.error });
  try {
    const outcome = await ingestMemberEvent(pool, res.locals.practiceProfile, req.params.id!, event, true);
    if (outcome === "not_found") return res.sendStatus(404);
    if (outcome === "closed") return res.sendStatus(409);
    return res.status(202).json({ accepted: true, duplicate: outcome === "duplicate" });
  } catch (error) { return handle(error, res); }
});

for (const finalize of [false, true]) {
  const path = "/sessions/:id/steps/:index" + (finalize ? "/details" : "");
  practiceRouter.post<{ id: string; index: string }>(path, async (req, res) => {
    if (!/^\d+$/.test(req.params.index!)) return res.sendStatus(400);
    try { return res.json(await sessions.record(res.locals.practiceProfile, req.params.id!, Number(req.params.index), req.body, finalize)); }
    catch (error) { return handle(error, res); }
  });
}

for (const action of ["complete", "abandon"] as const) {
  practiceRouter.post<{ id: string }>("/sessions/:id/" + action, async (req, res) => {
    try { return res.json(await sessions.close(res.locals.practiceProfile, req.params.id!, action === "complete")); }
    catch (error) { return handle(error, res); }
  });
}
