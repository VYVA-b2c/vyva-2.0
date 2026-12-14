import { createHmac, randomUUID } from "node:crypto";
import { Router, type Request, type Response } from "express";
import { authMiddleware, requireUser } from "../middleware/auth.js";

export const scheduledCheckinsRouter = Router();
scheduledCheckinsRouter.use(authMiddleware, requireUser);

async function forwardCheckin(req: Request, res: Response) {
  res.set("Cache-Control", "private, no-store");
  const user = req.user;
  if (!user?.authProvider) {
    res.sendStatus(401);
    return;
  }
  const { TELECARE_APP_CHECKIN_SIMULATION, VYVA_ENVIRONMENT, TELECARE_BRIDGE_URL,
    TELECARE_BRIDGE_ACCOUNT_ID, CONSUMER_BRIDGE_JWT_SECRET } = process.env;
  const legacySimulation = TELECARE_APP_CHECKIN_SIMULATION === "true" &&
    process.env.VERCEL_ENV !== "production" &&
    ["staging", "development", "test"].includes(VYVA_ENVIRONMENT ?? "");
  // Production rehearsals use an actual authenticated, freshly provisioned
  // synthetic Consumer account. Never derive identity or tenant from the body.
  const productionRehearsal = process.env.TELECARE_APP_CHECKIN_REHEARSAL === "true" &&
    /^synthetic_app_[a-zA-Z0-9_-]{12,100}$/.test(user.id) &&
    (process.env.TELECARE_APP_CHECKIN_REHEARSAL_SUBJECTS ?? "").split(",").map(id => id.trim()).includes(user.id);
  const config = (legacySimulation || productionRehearsal) &&
    TELECARE_BRIDGE_URL && TELECARE_BRIDGE_ACCOUNT_ID && CONSUMER_BRIDGE_JWT_SECRET &&
    CONSUMER_BRIDGE_JWT_SECRET.length >= 32;
  const submitting = req.method === "POST";
  if (!config) {
    res.json(submitting ? { recorded: false } : { prompts: [] });
    return;
  }
  const promptId = req.body?.promptId;
  if (submitting && (typeof promptId !== "string" || !/^app_[a-f0-9]+$/.test(promptId))) {
    res.sendStatus(400);
    return;
  }
  try {
    const url = new URL(`/api/v1/bridge/person/${encodeURIComponent(user.id)}/scheduled-checkins`, TELECARE_BRIDGE_URL);
    if (productionRehearsal && url.origin !== "https://console.vyva.life")
      throw new Error("Production rehearsal requires the canonical Care Operations bridge");
    if (url.protocol !== "https:" && !(url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname)))
      throw new Error("Invalid bridge address");
    const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const now = Math.floor(Date.now() / 1000);
    const claims = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({
      iss: "vyva-consumer", aud: "vyva-os-bridge-v1", sub: "vyva-consumer-bridge",
      account_id: TELECARE_BRIDGE_ACCOUNT_ID, iat: now, exp: now + 60, jti: randomUUID(),
    })}`;
    const signature = createHmac("sha256", CONSUMER_BRIDGE_JWT_SECRET!).update(claims).digest("base64url");
    const result = await fetch(url, {
      method: req.method, redirect: "error", signal: AbortSignal.timeout(5000),
      headers: { Authorization: `Bearer ${claims}.${signature}`, "Content-Type": "application/json" },
      ...(submitting ? { body: JSON.stringify({ promptId }) } : {}),
    });
    if (!result.ok) throw new Error("Bridge request failed");
    const body: unknown = await result.json();
    if (!body || typeof body !== "object" || Array.isArray(body))
      throw new Error("Invalid bridge response");
    res.json(productionRehearsal ? { ...body, syntheticRehearsal: true } : body);
  } catch {
    res.status(503).json({ error: "Scheduled check-ins unavailable" });
  }
}

scheduledCheckinsRouter.get("/", forwardCheckin);
scheduledCheckinsRouter.post("/", forwardCheckin);

// The app signs its own authenticated subject only. The console resolves the
// opaque ticket and independently checks the active member link and consent.
scheduledCheckinsRouter.post("/brain-coach", (req,res)=>{
  res.set("Cache-Control","private, no-store");
  const user=req.user, ticket=req.body?.ticket, key=process.env.BC_MEMBER_SECRET;
  if(!user?.authProvider || !user.id) return void res.sendStatus(401);
  if(!key || key.length<32) return void res.sendStatus(503);
  if(typeof ticket!=="string" || !/^[a-f0-9]{64}$/.test(ticket)) return void res.sendStatus(400);
  const expires=Date.now()+55*60_000;
  const proof=createHmac("sha256",key)
    .update(JSON.stringify(["scheduled-touch-v1",ticket,user.id,expires])).digest("hex");
  res.json({expires,proof});
});
