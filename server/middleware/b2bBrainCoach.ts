import { createHash, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

const id = /^[A-Za-z0-9_-]{1,160}$/;
const sessionPath = /^\/sessions(?:\/[0-9a-f-]{36}(?:\/steps\/\d+(?:\/details)?|\/events|\/complete|\/abandon)?)?$/i;

const digest = (value: string) => createHash("sha256").update(value).digest();

function safeBearer(value: string | undefined, secret: string | undefined) {
  if (!value?.startsWith("Bearer ") || !secret || secret.length < 32) return false;
  return timingSafeEqual(digest(value), digest(`Bearer ${secret}`));
}

export function b2bBrainCoachProfile(
  workspaceId: string,
  personId: string,
  env: NodeJS.ProcessEnv = process.env,
) {
  if (!id.test(workspaceId) || !id.test(personId)) return null;
  let mapping: unknown;
  try { mapping = JSON.parse(env.VYVA_B2B_BRAIN_COACH_PROFILE_MAP ?? "{}"); } catch { return null; }
  if (!mapping || typeof mapping !== "object" || Array.isArray(mapping)) return null;
  const profileId = (mapping as Record<string, unknown>)[`${workspaceId}:${personId}`];
  if (typeof profileId !== "string" || !id.test(profileId)) return null;
  const pilot = new Set((env.VYVA_BRAIN_COACH_VOICE_PILOT_USER_IDS ?? "").split(",").map(value => value.trim()).filter(Boolean));
  return pilot.has(profileId) ? profileId : null;
}

export function requireB2bBrainCoachService(req: Request, res: Response, next: NextFunction) {
  if (process.env.NODE_ENV === "production" && process.env.VERCEL_ENV !== "preview") {
    res.status(403).json({ error: "B2B Brain Coach bridge is restricted to Development preview" });
    return;
  }
  if (!sessionPath.test(req.path)) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  if (!safeBearer(req.headers.authorization, process.env.VYVA_B2B_BRAIN_COACH_TOKEN)) {
    res.status(401).json({ error: "Invalid B2B Brain Coach service credential" });
    return;
  }
  const workspaceId = String(req.headers["x-vyva-b2b-workspace-id"] ?? "");
  const personId = String(req.headers["x-vyva-b2b-person-id"] ?? "");
  const profileId = b2bBrainCoachProfile(workspaceId, personId);
  if (!profileId) {
    res.status(403).json({ error: "B2B person is not mapped to the controlled Brain Coach pilot" });
    return;
  }
  req.user = { id: profileId, role: "b2b_brain_coach_service" };
  next();
}
