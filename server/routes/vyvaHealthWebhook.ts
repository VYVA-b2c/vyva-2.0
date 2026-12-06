import crypto from "node:crypto";
import { Router } from "express";
import { healthInboundMessages, healthDeliveryStatuses, validHealthSignature, type HealthInbound, type HealthDelivery } from "../lib/vyvaHealthInbound.js";
import { saveHealthDelivery } from "../services/vyvaHealthDelivery.js";
import { saveHealthInbound } from "../services/vyvaHealthInbound.js";
import { sendHealthSelfTest } from "../services/vyvaHealthSelfTest.js";

export function createHealthWebhookRouter(save: (message: HealthInbound)=>Promise<string> = saveHealthInbound, saveDelivery: (receipt: HealthDelivery)=>Promise<boolean> = saveHealthDelivery) {
  const router=Router();
  router.post("/self-test",async(req,res)=>{
    res.setHeader("Cache-Control","no-store");
    try {
      const body=Buffer.isBuffer(req.body)?JSON.parse(req.body.toString("utf8")):null;
      if (!body || Object.keys(body).sort().join(",")!=="id,key" || typeof body.id!=="string" || typeof body.key!=="string") return res.sendStatus(400);
      return res.json(await sendHealthSelfTest(body.id,body.key));
    } catch { return res.status(409).json({error:"Test authorisation failed or the result is uncertain. Check the test log before retrying."}); }
  });
  router.get("/",(req,res)=>{
    const configured=process.env.META_VYVA_HEALTH_VERIFY_TOKEN || "";
    const token=typeof req.query["hub.verify_token"] === "string" ? req.query["hub.verify_token"] : "";
    const challenge=req.query["hub.challenge"];
    if (!configured) return res.sendStatus(503);
    if (req.query["hub.mode"]!=="subscribe" || typeof challenge!=="string" || !/^\d{1,100}$/.test(challenge) || Buffer.byteLength(token)!==Buffer.byteLength(configured) || !crypto.timingSafeEqual(Buffer.from(token),Buffer.from(configured))) return res.sendStatus(403);
    return res.type("text/plain").send(challenge);
  });
  router.post("/",async(req,res)=>{
    res.setHeader("Cache-Control","no-store");
    const secret=process.env.META_VYVA_HEALTH_APP_SECRET || "";
    if (!secret) return res.sendStatus(503);
    if (!Buffer.isBuffer(req.body) || !validHealthSignature(req.body,req.get("x-hub-signature-256")||"",secret)) return res.sendStatus(401);
    let payload:unknown;
    try { payload=JSON.parse(req.body.toString("utf8")); } catch { return res.sendStatus(400); }
    const messages=healthInboundMessages(payload);
    const statuses=healthDeliveryStatuses(payload);
    if (messages.length+statuses.length>100) return res.sendStatus(413);
    try { for(const receipt of statuses) await saveDelivery(receipt); for(const message of messages) await save(message); }
    catch { return res.status(503).json({error:"Incoming message storage unavailable. Retry required."}); }
    return res.json({ok:true,received:messages.length,statuses:statuses.length});
  });
  return router;
}
