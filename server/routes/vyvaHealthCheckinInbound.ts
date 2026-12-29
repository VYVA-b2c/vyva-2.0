import { and, desc, eq, gte, inArray, lte, notInArray, sql } from "drizzle-orm";
import { db } from "../db.js";
import { communicationsLog } from "../../shared/schema.js";
import { registeredSenders, senderForReceipt, type WhatsAppSender } from "../lib/brainCoachWhatsAppRoutes.js";
import { callMePayload, checkinPurpose, checkinReplyPurpose, signCheckinEvent, stopsOneProgramme, type CheckinEvent } from "../lib/checkinWhatsApp.js";
import { chooseHealthFollowup, healthDeliveryStatuses, healthInboundMessages, type HealthInbound } from "../lib/vyvaHealthInbound.js";
import { recipientHash, saveScheduledMarketOptOut, scheduledOptOutPurpose } from "./vyvaHealthScheduledLive.js";

const replyWindowMs = 24 * 3600_000;
const statusRaceMs = 120_000;

const receipt = { purpose: communicationsLog.purpose, recipient: communicationsLog.recipient,
  provider: communicationsLog.provider_message_id, metadata: communicationsLog.metadata };

async function sentMessage(id: string, sender: WhatsAppSender) {
  const [row] = await db.select(receipt).from(communicationsLog).where(and(
    inArray(communicationsLog.purpose, [checkinPurpose, checkinReplyPurpose]), eq(communicationsLog.provider_message_id, id))).limit(1);
  return row && senderForReceipt(row.metadata)?.id === sender.id ? row : undefined;
}

/** Meta can report delivery before its answer to our own request has been saved. */
async function stillSaving(sender: WhatsAppSender, recipient: string) {
  const [row] = await db.select(receipt).from(communicationsLog).where(and(
    eq(communicationsLog.purpose, checkinPurpose), eq(communicationsLog.recipient, recipient), eq(communicationsLog.status, "pending"),
    gte(communicationsLog.created_at, new Date(Date.now() - 60_000)))).limit(1);
  return Boolean(row) && senderForReceipt(row.metadata)?.id === sender.id;
}

/** The check-in a message answers. Most people type an answer without quoting the check-in, so an
 * unquoted message counts when a check-in is the last thing this number sent them. */
async function answeredCheckin(key: string, message: HealthInbound, sender: WhatsAppSender) {
  const recipient = recipientHash(key, message.from);
  if (message.replyTo) {
    const quoted = await sentMessage(message.replyTo, sender);
    if (quoted?.recipient !== recipient) return null;
    if (quoted.purpose === checkinPurpose) return quoted.provider;
    // They quoted our automatic reply, which belongs to an earlier check-in.
    const [original] = await db.select(receipt).from(communicationsLog).where(and(
      eq(communicationsLog.purpose, checkinPurpose), eq(communicationsLog.recipient, recipient), eq(communicationsLog.status, "accepted"),
      sql`${communicationsLog.metadata}->>'occurrence'=${(quoted.metadata as { occurrence?: string }).occurrence ?? ""}`)).limit(1);
    return original?.provider ?? null;
  }
  const received = Date.parse(message.receivedAt);
  const [latest] = await db.select(receipt)
    .from(communicationsLog).where(and(
      inArray(communicationsLog.recipient, [recipient, message.from]), eq(communicationsLog.channel, "whatsapp"),
      notInArray(communicationsLog.purpose, [checkinReplyPurpose, scheduledOptOutPurpose]),
      notInArray(communicationsLog.status, ["pending", "failed"]),
      sql`${communicationsLog.metadata}->>'senderPhoneNumberId'=${sender.phoneId}`,
      // Meta timestamps have whole-second precision; include that entire second.
      gte(communicationsLog.created_at, new Date(received - replyWindowMs)), lte(communicationsLog.created_at, new Date(received + 1000)),
    )).orderBy(desc(communicationsLog.created_at)).limit(1);
  return latest?.purpose === checkinPurpose ? latest.provider : null;
}

async function forward(key: string, event: CheckinEvent, send: typeof globalThis.fetch) {
  const body = JSON.stringify(event), time = String(Date.now());
  const response = await send("https://console.vyva.life/api/whatsapp/check-in", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(24_000), body,
    headers: { "content-type": "application/json", "x-vyva-live-time": time, "x-vyva-live-signature": signCheckinEvent(key, time, body) },
  });
  // Failing the webhook makes Meta deliver it again. The console ignores repeats.
  if (response.status !== 200 && response.status !== 202) throw new Error("Check-in event was not confirmed");
  return response.status;
}

/** Passes presses, replies and delivery updates for our check-ins to the console.
 * Both Meta endpoints verify the raw signature before invoking this. Runs even when
 * sending is switched off, so an answer to an earlier check-in is never lost. */
export async function forwardCheckinEvents(payload: unknown, secret: string, handled: Set<string>, send = globalThis.fetch) {
  const key = process.env.BC_LIVE_RELAY_SECRET;
  if (!key || key.length < 48) return;
  for (const sender of registeredSenders()) {
    if (process.env[sender.appSecretEnv] !== secret) continue;
    for (const message of healthInboundMessages(payload, sender.phoneId, sender.accountId)) {
      if (["system", "unsupported", "unknown"].includes(message.type) || (!message.replyTo && handled.has(message.id))) continue;
      // Ending Wellness, Brain Coach or medication reminders, even as an answer to a check-in, leaves check-ins on.
      // Once that programme has dealt with it, there is nothing for the care team to read.
      const oneProgramme = message.type === "text" && stopsOneProgramme(message.text);
      if (oneProgramme && handled.has(message.id)) continue;
      const reference = await answeredCheckin(key, message, sender);
      if (!reference) continue;
      const base = { reference, id: message.id, from: message.from };
      if (message.payload === callMePayload) {
        if (message.replyTo) { await forward(key, { type: "press", ...base }, send); handled.add(message.id); }
        continue;
      }
      // Saved first, so the console's answer to a STOP is refused. The message also
      // continues to the existing opt-out records.
      const stop = !oneProgramme && chooseHealthFollowup(message.text).optOut;
      if (stop) await saveScheduledMarketOptOut(key, message.from, message.id, sender);
      await forward(key, { type: "reply", ...base, text: message.text || `[${message.type}]` }, send);
      if (!stop) handled.add(message.id);
    }
    for (const update of healthDeliveryStatuses(payload, sender.phoneId, sender.accountId)) {
      const sent = await sentMessage(update.id, sender);
      if (!sent && await stillSaving(sender, recipientHash(key, update.recipient))) throw new Error("Check-in is still being saved");
      if (sent?.purpose !== checkinPurpose) continue;
      const status = await forward(key, { type: "status", reference: update.id, status: update.status }, send);
      // An update can overtake the console saving the message ID. Ask Meta to repeat it.
      if (status === 202 && Date.now() - Date.parse(update.at) < statusRaceMs) throw new Error("Check-in is not recorded yet");
    }
  }
}
