import type { Response } from "express";
import { and, eq, sql } from "drizzle-orm";
import { scheduledRelayDatabase } from "../scheduled-relay-db.js";
import { communicationsLog } from "../../shared/schema.js";
import { marketSender, senderForReceipt, senderMetadata, type WhatsAppSender } from "../lib/brainCoachWhatsAppRoutes.js";
import { checkinMessage, checkinPurpose, checkinReplyPurpose, checkinSendingEnabled, checkinTemplateName, checkinTemplateReady, type CheckinOperation } from "../lib/checkinWhatsApp.js";

type Graph = (sender: WhatsAppSender, path: string, payload?: object) => Promise<globalThis.Response>;
type Tools = { graph: Graph; recipientFor: (phone: string) => string; optedOut: (phone: string) => Promise<boolean> };

async function priorSend(tx: Pick<ReturnType<typeof scheduledRelayDatabase>, "select">, purpose: string, field: "occurrence" | "replyTo", value: string) {
  const [row] = await tx.select({ status: communicationsLog.status, recipient: communicationsLog.recipient,
    provider: communicationsLog.provider_message_id, metadata: communicationsLog.metadata })
    .from(communicationsLog).where(and(eq(communicationsLog.purpose, purpose),
      sql`${communicationsLog.metadata}->>${field}::text=${value}`)).limit(1);
  return row;
}

/** Handles the three check-in requests. The caller has already verified the console's signature. */
export async function relayCheckin(operation: CheckinOperation, res: Response, { graph, recipientFor, optedOut }: Tools) {
  if (!checkinSendingEnabled()) return res.sendStatus(503);
  const db = scheduledRelayDatabase();

  // Claims the row before contacting Meta. If Meta's answer is lost, the row stays
  // pending and later attempts are refused: a member is never messaged twice.
  const sendOnce = async (sender: WhatsAppSender, purpose: string, field: "occurrence" | "replyTo", value: string,
      phone: string, message: object, metadata: object) => {
    const recipient = recipientFor(phone);
    const claim = await db.transaction(async tx => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${purpose + ":" + value}))`);
      const prior = await priorSend(tx, purpose, field, value);
      if (prior) return prior.status === "accepted" && prior.recipient === recipient && prior.provider?.startsWith("wamid.")
        ? { accepted: prior.provider } : null;
      const [row] = await tx.insert(communicationsLog).values({ purpose, recipient, channel: "whatsapp", status: "pending",
        metadata: { [field]: value, ...senderMetadata(sender), ...metadata } }).returning({ id: communicationsLog.id });
      return { claimed: row.id };
    });
    if (!claim) return res.sendStatus(409);
    if ("accepted" in claim) return res.json({ messages: [{ id: claim.accepted }] });
    const delivered = await graph(sender, sender.phoneId + "/messages", message);
    const result = await delivered.json() as { messages?: { id?: string; message_status?: string }[] };
    const sent = result.messages?.[0];
    if (!delivered.ok || !sent?.id?.startsWith("wamid.") || (sent.message_status && sent.message_status !== "accepted")) {
      await db.update(communicationsLog).set({ status: "failed" }).where(eq(communicationsLog.id, claim.claimed));
      return res.sendStatus(502);
    }
    await db.update(communicationsLog).set({ status: "accepted", provider_message_id: sent.id, sent_at: new Date() })
      .where(eq(communicationsLog.id, claim.claimed));
    return res.json({ messages: [{ id: sent.id }] });
  };

  if (operation.type === "checkin_reply") {
    // The number comes from the original check-in, even if its country has since moved to another one.
    const original = await priorSend(db, checkinPurpose, "occurrence", operation.occurrence);
    const sender = original ? senderForReceipt(original.metadata) : undefined;
    if (!original || original.status !== "accepted" || original.recipient !== recipientFor(operation.phone) ||
        !sender || !process.env[sender.tokenEnv]) return res.sendStatus(403);
    if (await optedOut(operation.phone)) return res.sendStatus(403);
    return sendOnce(sender, checkinReplyPurpose, "replyTo", operation.replyTo, operation.phone,
      { messaging_product: "whatsapp", to: operation.phone.slice(1), type: "text", text: { body: operation.text } },
      { occurrence: operation.occurrence });
  }

  if (operation.type === "checkin") {
    // A retry gets the first result even if the number or template has since been withdrawn.
    const prior = await priorSend(db, checkinPurpose, "occurrence", operation.occurrence);
    if (prior) {
      if (prior.recipient !== recipientFor(operation.phone)) return res.sendStatus(403);
      return prior.status === "accepted" && prior.provider?.startsWith("wamid.")
        ? res.json({ messages: [{ id: prior.provider }] }) : res.sendStatus(409);
    }
  }
  const sender = marketSender(operation.market, process.env, operation.transitionalMarket);
  if (!sender || !process.env[sender.tokenEnv] || !process.env[sender.appSecretEnv] || !process.env[sender.verifyTokenEnv])
    return res.sendStatus(503);
  if (operation.type === "checkin" && sender.id !== operation.senderRoute) return res.sendStatus(403);
  const query = new URLSearchParams({ name: checkinTemplateName(operation.callMe), language: JSON.stringify([operation.language]),
    fields: "name,status,language,category,components", limit: "100" });
  const templates = await graph(sender, sender.accountId + "/message_templates?" + query.toString());
  const listed = await templates.json() as { data?: unknown[] };
  if (!templates.ok || !listed.data?.some(row => checkinTemplateReady(row, operation))) return res.sendStatus(503);
  if (operation.type === "checkin_preflight") return res.json({ ready: true, senderRoute: sender.id });
  if (await optedOut(operation.phone)) return res.sendStatus(403);
  return sendOnce(sender, checkinPurpose, "occurrence", operation.occurrence, operation.phone, checkinMessage(operation),
    { senderMarket: operation.market, ...(operation.transitionalMarket ? { transitionalMarket: operation.transitionalMarket } : {}) });
}
