import type { Request, Response } from "express";
import { verifyLegacyConciergeToolToken } from "../lib/legacyConciergeToolAuth.js";

export async function legacyConciergeToolAuthHandler(req: Request, res: Response) {
  res.set("Cache-Control", "private, no-store");
  const token = req.get("authorization")?.match(/^Bearer\s+([^\s]+)$/i)?.[1];
  if (!token || token.length > 2048) return res.sendStatus(401);

  const userId = await verifyLegacyConciergeToolToken(token);
  if (!userId) return res.sendStatus(401);
  if (typeof req.body?.user_id !== "string" || req.body.user_id !== userId) {
    return res.sendStatus(403);
  }

  return res.sendStatus(204);
}
