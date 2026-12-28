import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { eq } from "drizzle-orm";
import { db } from "../db.js";
import { profiles } from "../../shared/schema.js";
import { authMiddleware, requireAdminUser } from "../middleware/auth.js";
import { readAuthSessionCookie } from "../lib/sessionCookie.js";
import { verifyToken } from "../lib/jwt.js";

const endpoint = "https://console.vyva.life/api/v1/platform/admin-handoff";
export const consoleHandoff = Router();

consoleHandoff.post("/", rateLimit({ windowMs: 60_000, limit: 30 }), (req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  if (req.get("origin") !== "https://v2.vyva.life" || !req.is("application/json")) {
    res.sendStatus(403);
    return;
  }
  next();
}, authMiddleware, requireAdminUser, async (req, res) => {
  const subject = req.user?.id;
  const secret = process.env.VYVA_ADMIN_HANDOFF_SECRET;
  const target = req.body?.target;
  if (!subject || req.user?.role !== "admin" || !["legacy", "supabase"].includes(req.user.authProvider ?? "") ||
      !secret || !/^[a-f0-9]{64}$/.test(secret) || process.env.NODE_ENV !== "production" ||
      (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== "production")) {
    res.sendStatus(403);
    return;
  }
  if (typeof target !== "string" || Object.keys(req.body).length !== 1 || target.length > 256 ||
      !/^\/platform\/accounts(?:\?vertical=[a-z_]+|\/new\?product=[a-z_]+(?:&classification=demo)?|\/[\w-]{1,160}\?section=Workspace&addWorkspace=1&product=[a-z_]+)$/.test(target)) {
    res.sendStatus(400);
    return;
  }
  try {
    // Don't promote a purpose-specific JWT, an email override or a dev header.
    if (req.user.authProvider === "legacy") {
      const token = req.get("authorization")?.match(/^Bearer (.+)$/)?.[1] ?? readAuthSessionCookie(req);
      if (!token || await verifyToken(token, true) !== subject) {
        res.sendStatus(403);
        return;
      }
    }
    const [profile] = await db.select({ role: profiles.role, status: profiles.account_status })
      .from(profiles).where(eq(profiles.id, subject)).limit(1);
    if (profile?.role !== "admin" || profile.status !== "enabled") {
      res.sendStatus(403);
      return;
    }
    const response = await fetch(endpoint, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(6000),
      headers: { Authorization: "Bearer " + secret, "Content-Type": "application/json" },
      body: JSON.stringify({ subject, target }),
    });
    const payload: unknown = response.ok ? await response.json() : null;
    const code = payload && typeof payload === "object" && "code" in payload ? payload.code : null;
    if (typeof code !== "string" || !/^[\w-]{43}$/.test(code)) {
      res.sendStatus(403);
      return;
    }
    res.json({ code });
  } catch {
    res.sendStatus(503);
  }
});
