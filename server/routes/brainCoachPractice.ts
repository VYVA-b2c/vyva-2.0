import { Router, type Request, type Response, type RequestHandler } from "express";
import { pool } from "../db.js";
import { getActiveProfileContext } from "../lib/profileAccess.js";
import { isBrainCoachSelfAccess } from "../lib/brainCoachCaregiverAccess.js";
import { openStudioVoice, productionCoachEnabled } from "../lib/brainCoach/studioClient.js";
import { VoiceSessions, VoiceSessionError } from "../lib/brainCoach/voiceSessions.js";
import { ingestMemberEvent, validateMemberEvent } from "../lib/brainCoach/dashboard/events.js";

export function practiceProgram(profileId: string, env: NodeJS.ProcessEnv): string | undefined {
  const members = (env.VYVA_BRAIN_COACH_VOICE_PILOT_USER_IDS ?? "").split(",").map(id => id.trim());
  const program = env.BRAIN_COACH_VOICE_PROGRAM_KEY?.trim();
  if (productionCoachEnabled(env) && env.BRAIN_COACH_VOICE_PROVIDER === "openai" &&
      members.includes(profileId) && program && /^[a-zA-Z0-9_-]{1,100}$/.test(program)) return program;
}

const sessions = new VoiceSessions(pool);
export const practiceRouter = Router();

export const requireVoicePractice: RequestHandler = async (req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  const accountId = (req as Request & { user: { id: string } }).user.id;
  const program = practiceProgram(accountId, process.env);
  if (!program) return res.sendStatus(403);
  try {
    const member = await getActiveProfileContext(accountId);
    if (!member.profileId || member.profileId !== accountId || member.needsProfileSetup || member.needsProfileSelection ||
        !isBrainCoachSelfAccess({ actorUserId: accountId, targetUserId: member.profileId, activeProfileId: member.profileId, activeProfileRole: member.role })) {
      return res.sendStatus(403);
    }
    res.locals.practiceProfile = member.profileId;
    res.locals.practiceProgram = program;
    next();
  } catch { return res.sendStatus(503); }
};

practiceRouter.get("/status", (req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  const accountId = (req as Request & { user: { id: string } }).user.id;
  if (!practiceProgram(accountId, process.env)) return res.json({ enabled: false });
  next();
}, requireVoicePractice, (_req, res) => res.json({
  enabled: true, profileId: res.locals.practiceProfile, practiceProgram: res.locals.practiceProgram,
}));

practiceRouter.use(requireVoicePractice);

function handle(error: unknown, res: Response) {
  if (error instanceof VoiceSessionError) return res.status(error.status).json({ error: error.message });
  return res.status(503).json({ error: "Voice practice is unavailable." });
}

export const launchVoicePractice: RequestHandler = (req, res) => {
  if (req.body?.profileId != null && req.body.profileId !== res.locals.practiceProfile) return res.sendStatus(403);
  return res.json({ provider: "studio", program_key: res.locals.practiceProgram, profile_id: res.locals.practiceProfile });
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
  if (req.body?.program_key !== res.locals.practiceProgram) return res.sendStatus(403);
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
