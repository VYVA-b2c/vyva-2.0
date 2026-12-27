import {receiveCheckins} from "./publicCheckin.js";
import { handlePrivateReplies } from "./privateAppointment.js";
import { responses, bridge } from "../lib/bouyguesMedication.mjs";
import type { Request, Response } from "express";
import { healthDeliveryStatuses, healthInboundMessages, validHealthSignature } from "../lib/vyvaHealthInbound.js";
import { saveHealthDelivery } from "../services/vyvaHealthDelivery.js";
import { pool } from "../db.js";
import { registeredSenders } from "../lib/brainCoachWhatsAppRoutes.js";
import { scheduledPlayPurpose } from "../lib/brainCoach/scheduledBrainPlay.mjs";
import { dualReportRecipient, saveDualReportReceipt } from "../lib/brainCoach/dualReportDelivery.mjs";
import { liveScheduledRelayKey } from "./vyvaHealthScheduledLive.js";
import { saveHealthInbound } from "../services/vyvaHealthInbound.js";
import { forwardPrivateCallingEvent, forwardScheduledCallingOffers, privateInboundOffers } from "./vyvaHealthPrivateCalling.js";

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
  const relayKey = liveScheduledRelayKey();
  const reportReceipts = relayKey ? registeredSenders().flatMap(sender =>
    healthDeliveryStatuses(payload, sender.phoneId, sender.accountId).map(receipt => ({ sender, receipt }))) : [];
  if (messages.length + receipts.length > 100 || messages.length + reportReceipts.length > 100) return res.sendStatus(413);
  try {
    for (const receipt of receipts) await saveHealthDelivery(receipt);
    for (const { sender, receipt } of reportReceipts) {
      await saveDualReportReceipt(pool, scheduledPlayPurpose, sender.phoneId, receipt, dualReportRecipient(receipt.recipient, relayKey));
    }
    // Only after the existing Meta signature check. Keep medication replies out of marketing drafts.
    const handled = await handlePrivateReplies(payload,secret); await receiveCheckins(payload,secret,handled);
    const events = responses(payload);
    for (const event of events) if (event.op === "reply") handled.add(event.messageId);
    for (const message of messages) if (!handled.has(message.id)) await saveHealthInbound(message);
    if (process.env.BOUYGUES_MED_BRIDGE) {
      for (const event of events) await bridge(event.op, event.data);
    }
  } catch {
    return res.status(503).json({ error: "Incoming message storage unavailable. Retry required." });
  }
  try { await forwardScheduledCallingOffers(payload, secret); } catch { return res.sendStatus(503); }
  if (process.env.VYVA_PRIVATE_CALL_ENABLED === "1" &&
      privateInboundOffers(payload, process.env.VYVA_PRIVATE_CALL_TESTER ?? "").size) {
    return forwardPrivateCallingEvent(payload, res);
  }
  return res.json({ ok: true, received: messages.length, statuses: receipts.length });
}
