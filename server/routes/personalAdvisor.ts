import { Router, type Request, type Response } from "express";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, pool } from "../db.js";
import { profiles } from "../../shared/schema.js";
import { advisorSettingsSchema, defaultAdvisorSettings, type AdvisorOverview } from "../../shared/personalAdvisor.js";
import { getActiveProfileContext } from "../lib/profileAccess.js";
import { advisorCanStart, advisorConfig, advisorReadiness } from "../lib/personalAdvisor/config.js";
import { startAdvisorSession } from "../lib/personalAdvisor/session.js";
import { deleteComparison, endSession, listComparisons, loadSettings, saveDocument, saveSettings, sessionIsOpen } from "../lib/personalAdvisor/store.js";
import { readDocumentHelp } from "./documentHelpReader.js";
import { sendAdvisorStartError } from "./personalAdvisorTools.js";

// The signed-in person's own Personal Advisor. Mounted behind authMiddleware and requireUser.
const router = Router();
const uuid = z.string().uuid();
const startSchema = z.object({ request: z.string().trim().max(200).optional() }).strict();

async function person(req: Request) {
  const context = await getActiveProfileContext(req.user!.id);
  if (!context.profileId) return null;
  const [profile] = await db.select({ name: profiles.preferred_name, language: profiles.language, preference: profiles.language_preference })
    .from(profiles).where(eq(profiles.id, context.profileId)).limit(1);
  if (!profile) return null;
  // Only the person can agree to being remembered, not someone who manages their account.
  return { id: context.profileId, self: context.profileId === req.user!.id || context.role === "elder", name: profile.name, language: profile.preference ?? profile.language };
}
type Person = NonNullable<Awaited<ReturnType<typeof person>>>;

const handle = (run: (req: Request, res: Response, who: Person) => Promise<unknown>) => async (req: Request, res: Response) => {
  res.set("Cache-Control", "no-store");
  if (!advisorConfig().enabled) return res.status(404).json({ code: "advisor_disabled" });
  try {
    const who = await person(req);
    if (!who) return res.status(409).json({ code: "profile_required" });
    return await run(req, res, who);
  } catch (error) {
    console.error("[advisor]", error instanceof Error ? error.message : "failed");
    return res.status(503).json({ code: "advisor_unavailable" });
  }
};

router.get("/", (req, res, next) => {
  if (advisorConfig().enabled) return next();
  return res.set("Cache-Control", "no-store").json({ enabled: false } satisfies AdvisorOverview);
}, handle(async (_req, res, who) => {
  const [settings, comparisons] = await Promise.all([loadSettings(pool, who.id), listComparisons(pool, who.id)]);
  return res.json({
    enabled: true, canStart: advisorCanStart(advisorConfig()),
    settings: settings ?? defaultAdvisorSettings(who.language), comparisons,
  } satisfies AdvisorOverview);
}));

router.put("/settings", handle(async (req, res, who) => {
  const parsed = advisorSettingsSchema.safeParse(req.body);
  if (!parsed.success) {
    const code = parsed.error.issues.map((issue) => issue.message).find((message) => ["personal_number", "consent_required"].includes(message));
    return res.status(400).json({ code: code ?? "invalid_settings" });
  }
  if (parsed.data.remember && !who.self && !(await loadSettings(pool, who.id))?.remember) return res.status(403).json({ code: "person_must_agree" });
  await saveSettings(pool, who.id, req.user!.id, parsed.data);
  return res.json({ settings: parsed.data });
}));

router.post("/session", handle(async (req, res, who) => {
  const parsed = startSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ code: "invalid_request" });
  const settings = await loadSettings(pool, who.id) ?? defaultAdvisorSettings(who.language);
  const earlier = settings.remember ? await listComparisons(pool, who.id) : [];
  try {
    return res.json(await startAdvisorSession(pool, advisorConfig(), {
      owner: { realm: "b2c", profileId: who.id }, language: settings.language, topics: settings.topics,
      variables: {
        ...settings, preferredName: who.name, currentRequest: parsed.data.request,
        previousComparisons: earlier.filter((item) => !["legal_or_administrative", "scam_prevention"].includes(item.category)).map((item) => item.title),
      },
    }));
  } catch (error) {
    return sendAdvisorStartError(res, error);
  }
}));

router.post("/session/:id/document", handle(async (req, res, who) => {
  const id = uuid.safeParse(req.params.id);
  if (!id.success || !(await sessionIsOpen(pool, id.data, who.id))) return res.status(404).json({ code: "session_ended" });
  const settings = await loadSettings(pool, who.id) ?? defaultAdvisorSettings(who.language);
  if (!settings.topics.includes("letters") && !settings.topics.includes("bills")) return res.status(403).json({ code: "topic_not_enabled" });
  const reading = await readDocumentHelp(req.body?.image, settings.language, "not-sure");
  if (!reading) return res.status(400).json({ code: "invalid_document" });
  if (reading.status === "read" && !(await saveDocument(pool, id.data, who.id, reading))) return res.status(404).json({ code: "session_ended" });
  return res.json({ status: reading.status });
}));

router.post("/session/:id/end", handle(async (req, res, who) => {
  const id = uuid.safeParse(req.params.id);
  if (id.success) await endSession(pool, id.data, who.id);
  return res.sendStatus(204);
}));

router.delete("/comparisons/:id", handle(async (req, res, who) => {
  const id = uuid.safeParse(req.params.id);
  return res.sendStatus(id.success && await deleteComparison(pool, who.id, id.data) ? 204 : 404);
}));

export function advisorReadinessHandler(_req: Request, res: Response) {
  return res.set("Cache-Control", "no-store").json(advisorReadiness(advisorConfig()));
}

export default router;
