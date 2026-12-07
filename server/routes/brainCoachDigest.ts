import { Router } from "express";
import { pool } from "../db.js";
import { optOutOfDigest, parseUnsubscribeToken } from "../lib/brainCoach/dashboard/familyDigest.js";

const router = Router();
// Public by design: the signed token is the credential. One click, no login.
router.get("/unsubscribe", async (req, res) => {
  const parsed = parseUnsubscribeToken(String(req.query.t ?? ""));
  if (!parsed) return res.status(400).type("html").send("<p>This link is not valid.</p>");
  try {
    await optOutOfDigest(pool, parsed.userId, parsed.profileId);
    return res.type("html").send("<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><body style='font-family:system-ui;max-width:480px;margin:15vh auto;padding:0 16px'><p>Done. You will no longer receive this weekly email. / Listo. / Fait. / Erledigt. / Pronto.</p>");
  } catch (e) {
    console.error("[brain-coach-digest] unsubscribe failed:", e);
    return res.status(500).type("html").send("<p>Something went wrong. Please try again.</p>");
  }
});
export default router;
