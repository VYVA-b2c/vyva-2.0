import type { Request, Response } from "express";
import { healthDeliveryStatuses, healthInboundMessages, validHealthSignature } from "../lib/vyvaHealthInbound.js";
import { saveHealthDelivery } from "../services/vyvaHealthDelivery.js";
import { saveHealthInbound } from "../services/vyvaHealthInbound.js";
import { privateStudioTextMessages, sendPrivateStudioTextReply } from "../services/vyvaHealthPrivateText.js";
import { forwardPrivateCallingEvent, privateInboundOffers } from "./vyvaHealthPrivateCalling.js";

export async function postVyvaHealthWebhook(req: Request, res: Response) {
  res.setHeader("Cache-Control", "no-store");
  const secret = process.env.META_VYVA_HEALTH_APP_SECRET;
  if (!secret) return res.sendStatus(503);
  if (!Buffer.isBuffer(req.body) || !validHealthSignature(req.body, req.get("x-hub-signature-256") ?? "", secret)) {
    return res.sendStatus(401);
  }

  let payload: unknown;
  try {
    payload = JSON.parse(req.body.toString("utf8"));
  } catch {
    return res.sendStatus(400);
  }
  const messages = healthInboundMessages(payload);
  const receipts = healthDeliveryStatuses(payload);
  if (messages.length + receipts.length > 100) return res.sendStatus(413);
  try {
    for (const receipt of receipts) await saveHealthDelivery(receipt);
    for (const message of messages) await saveHealthInbound(message);
  } catch {
    return res.status(503).json({ error: "Incoming message storage unavailable. Retry required." });
  }
  if (process.env.VYVA_PRIVATE_CALL_ENABLED === "1" &&
      privateInboundOffers(payload, process.env.VYVA_PRIVATE_CALL_TESTER ?? "").size) {
    return forwardPrivateCallingEvent(payload, res);
  }
  if (process.env.VYVA_PRIVATE_TEXT_ENABLED === "1") {
    try {
      for (const message of privateStudioTextMessages(payload, process.env.VYVA_PRIVATE_CALL_TESTER ?? "")) {
        await sendPrivateStudioTextReply(message);
      }
    } catch {
      return res.status(503).json({ error: "Private Studio reply temporarily unavailable." });
    }
  }
  return res.json({ ok: true, received: messages.length, statuses: receipts.length });
}
