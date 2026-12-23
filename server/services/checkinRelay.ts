import { createHmac } from "node:crypto";
import { and, desc, eq, gt, inArray, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db.js";
import { communicationsLog } from "../../shared/schema.js";
import { marketSender, registeredSenders, senderForReceipt, senderMetadata, type WhatsAppSender } from "../lib/brainCoachWhatsAppRoutes.js";
import { recipientHash } from "../lib/scheduledRecipient.js";
import { chooseHealthFollowup, healthDeliveryStatuses, healthInboundMessages } from "../lib/vyvaHealthInbound.js";

// Scheduled check-ins for the console (OS-final, docs/architecture/whatsapp-check-ins.md).
// The console decides who is contacted; the numbers and keys stay here.
export const checkinPurpose = "scheduled_console_checkin";
export const checkinReplyPurpose = "scheduled_console_checkin_reply";
const consoleUrl = "https://console.vyva.life/api/whatsapp/check-in";
const callMePayload = "vyva_call_me";

const occurrence = z.string().regex(/^[a-f0-9]{64}$/);
const phone = z.string().regex(/^\+[1-9]\d{7,14}$/);
const market = z.string().regex(/^[A-Z]{2}$/);
const language = z.enum(["en_GB", "de", "es", "fr", "pt_PT"]);
export const checkinOperations = [
  z.object({ type: z.literal("checkin_preflight"), language, callMe: z.boolean(), market, transitionalMarket: market.optional() }).strict(),
  z.object({ type: z.literal("checkin"), occurrence, phone, language, callMe: z.boolean(), market, transitionalMarket: market.optional(),
    senderRoute: z.string().regex(/^[a-z0-9_]{1,60}$/),
    parameters: z.tuple([z.string().min(1).max(100).refine(value => !/[\r\n\t]| {5}/.test(value))]) }).strict(),
  z.object({ type: z.literal("checkin_reply"), occurrence, phone, replyTo: z.string().regex(/^wamid\.[\w+=/.-]{1,400}$/),
    text: z.string().trim().min(1).max(1000) }).strict(),
] as const;
type Operation = z.infer<typeof checkinOperations[number]>;
type Graph = (sender: WhatsAppSender, path: string, payload?: object) => Promise<globalThis.Response>;
type Answer = { status: number; body?: object };

const templateName = (callMe: boolean) => callMe ? "vyva_checkin_call_v1" : "vyva_checkin_v1";
const meta = (field: string) => sql`${communicationsLog.metadata}->>${sql.raw("'" + field + "'")}`;

async function templateReady(graph: Graph, sender: WhatsAppSender, callMe: boolean, code: string) {
  const name = templateName(callMe);
  const query = new URLSearchParams({ name, language: JSON.stringify([code]), fields: "name,status,language,category,components", limit: "100" });
  const response = await graph(sender, sender.accountId + "/message_templates?" + query.toString());
  const result = await response.json() as { data?: { name: string; language: string; status: string; category: string;
    components?: { type: string; buttons?: { type: string }[] }[] }[] };
  return response.ok && result.data?.some(row => {
    const buttons = row.components?.flatMap(component => component.buttons ?? []) ?? [];
    return row.name === name && row.language === code && row.status === "APPROVED" && row.category === "UTILITY" &&
      (callMe ? buttons.length === 1 && buttons[0].type === "QUICK_REPLY" : buttons.length === 0);
  }) === true;
}

/** Sends once per claim. An unclear answer from Meta is never retried, so nobody is messaged twice. */
async function sendOnce(graph: Graph, sender: WhatsAppSender, recipient: string, purpose: string, claimKey: string, same: SQL, metadata: object, message: object): Promise<Answer> {
  const claim = await db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${claimKey}))`);
    const [prior] = await tx.select({ status: communicationsLog.status, recipient: communicationsLog.recipient, provider: communicationsLog.provider_message_id })
      .from(communicationsLog).where(and(eq(communicationsLog.purpose, purpose), same)).limit(1);
    if (prior) return prior.status === "accepted" && prior.recipient === recipient && prior.provider?.startsWith("wamid.") ? { accepted: prior.provider } : null;
    const [row] = await tx.insert(communicationsLog).values({ purpose, recipient, channel: "whatsapp", status: "pending",
      metadata: { ...metadata, ...senderMetadata(sender) } }).returning({ id: communicationsLog.id });
    return { claimed: row.id };
  });
  if (!claim) return { status: 409 };
  if ("accepted" in claim) return { status: 200, body: { messages: [{ id: claim.accepted }] } };
  const response = await graph(sender, sender.phoneId + "/messages", message);
  const result = await response.json() as { messages?: { id?: string; message_status?: string }[] };
  const sent = result.messages?.[0];
  if (!response.ok || !sent?.id?.startsWith("wamid.") || (sent.message_status && sent.message_status !== "accepted")) {
    await db.update(communicationsLog).set({ status: "failed" }).where(eq(communicationsLog.id, claim.claimed));
    return { status: 502 };
  }
  await db.update(communicationsLog).set({ status: "accepted", provider_message_id: sent.id, sent_at: new Date() }).where(eq(communicationsLog.id, claim.claimed));
  return { status: 200, body: { messages: [{ id: sent.id }] } };
}

/** Called only after the console's signature has been verified. */
export async function runCheckinOperation(operation: Operation, key: string, graph: Graph, optedOut: (key: string, phone: string) => Promise<boolean>): Promise<Answer> {
  if (operation.type === "checkin_reply") {
    const recipient = recipientHash(key, operation.phone);
    const [original] = await db.select({ metadata: communicationsLog.metadata }).from(communicationsLog).where(and(
      eq(communicationsLog.purpose, checkinPurpose), eq(communicationsLog.status, "accepted"), eq(communicationsLog.recipient, recipient),
      sql`${meta("occurrence")}=${operation.occurrence}`)).limit(1);
    // Always the number that sent the check-in, whatever the country list says now.
    const sender = original && senderForReceipt(original.metadata);
    if (!sender || !process.env[sender.tokenEnv] || await optedOut(key, operation.phone)) return { status: 403 };
    return sendOnce(graph, sender, recipient, checkinReplyPurpose, operation.replyTo, sql`${meta("replyTo")}=${operation.replyTo}`,
      { occurrence: operation.occurrence, replyTo: operation.replyTo },
      { messaging_product: "whatsapp", to: operation.phone.slice(1), type: "text", context: { message_id: operation.replyTo }, text: { body: operation.text } });
  }
  const sender = marketSender(operation.market, process.env, operation.transitionalMarket);
  if (!sender || !process.env[sender.tokenEnv] || !process.env[sender.appSecretEnv] || !process.env[sender.verifyTokenEnv]) return { status: 503 };
  if (operation.type === "checkin_preflight")
    return await templateReady(graph, sender, operation.callMe, operation.language) ? { status: 200, body: { ready: true, senderRoute: sender.id } } : { status: 503 };
  if (sender.id !== operation.senderRoute || await optedOut(key, operation.phone)) return { status: 403 };
  return sendOnce(graph, sender, recipientHash(key, operation.phone), checkinPurpose, operation.occurrence, sql`${meta("occurrence")}=${operation.occurrence}`,
    { occurrence: operation.occurrence, senderMarket: operation.market, callMe: operation.callMe },
    { messaging_product: "whatsapp", to: operation.phone.slice(1), type: "template",
      template: { name: templateName(operation.callMe), language: { code: operation.language }, components: [
        { type: "body", parameters: operation.parameters.map(text => ({ type: "text", text })) },
        ...(operation.callMe ? [{ type: "button", sub_type: "quick_reply", index: "0", parameters: [{ type: "payload", payload: callMePayload }] }] : []),
      ] } });
}

async function tellConsole(key: string, event: object) {
  const body = JSON.stringify(event), time = String(Date.now());
  const response = await fetch(consoleUrl, { method: "POST", redirect: "error", signal: AbortSignal.timeout(24_000), body, headers: {
    "content-type": "application/json", "x-vyva-live-time": time,
    "x-vyva-live-signature": createHmac("sha256", key).update(`checkin-inbound-v1\n${time}\n${body}`).digest("hex") } });
  if (![200, 202].includes(response.status)) throw new Error("The console did not confirm the check-in event");
  return response.status;
}

const receipt = { provider: communicationsLog.provider_message_id, metadata: communicationsLog.metadata, sentAt: communicationsLog.sent_at, purpose: communicationsLog.purpose };
const sameSender = (metadata: unknown, sender: WhatsAppSender) => senderForReceipt(metadata)?.id === sender.id;

/** The check-in a member is answering: the message they replied to, or today's latest when they just write back. */
async function answeredCheckin(recipient: string, replyTo: string | null, sender: WhatsAppSender) {
  const scope = [eq(communicationsLog.recipient, recipient), eq(communicationsLog.status, "accepted")];
  let [row] = await db.select(receipt).from(communicationsLog).where(and(...scope,
    inArray(communicationsLog.purpose, [checkinPurpose, checkinReplyPurpose]),
    replyTo ? eq(communicationsLog.provider_message_id, replyTo) : gt(communicationsLog.sent_at, new Date(Date.now() - 86400000)),
  )).orderBy(desc(communicationsLog.sent_at)).limit(1);
  if (row?.purpose === checkinReplyPurpose)
    [row] = await db.select(receipt).from(communicationsLog).where(and(...scope, eq(communicationsLog.purpose, checkinPurpose),
      sql`${meta("occurrence")}=${(row.metadata as { occurrence?: string }).occurrence ?? ""}`)).limit(1);
  return row?.provider && sameSender(row.metadata, sender) ? row : null;
}

/** Passes answers, "Call me" presses and delivery updates to the console. Call only after
 * Meta's signature is verified. An error makes Meta deliver the same event again. */
export async function forwardCheckinEvents(payload: unknown, secret: string, handled: Set<string>, saveStop: (key: string, phone: string, id: string, sender: WhatsAppSender) => Promise<void>) {
  const key = process.env.BC_LIVE_RELAY_SECRET;
  if (!key || key.length < 48) return;
  for (const sender of registeredSenders()) {
    if (process.env[sender.appSecretEnv] !== secret) continue;
    for (const message of healthInboundMessages(payload, sender.phoneId, sender.accountId)) {
      if (handled.has(message.id) || ["system", "unsupported", "unknown"].includes(message.type)) continue;
      const row = await answeredCheckin(recipientHash(key, message.from), message.replyTo, sender);
      if (!row) continue;
      // "Stop, I fell" must both stop the messages and reach the care team. The
      // stop is saved first, and the message also keeps its usual stop handling.
      const stop = chooseHealthFollowup(message.text).optOut;
      if (stop) await saveStop(key, message.from, message.id, sender);
      const press = message.type === "button" && (row.metadata as { callMe?: boolean }).callMe === true;
      await tellConsole(key, { type: press ? "press" : "reply", reference: row.provider, id: message.id, from: message.from,
        ...(press ? {} : { text: message.text || `[${message.type}]` }) });
      if (!stop) handled.add(message.id);
    }
    for (const update of healthDeliveryStatuses(payload, sender.phoneId, sender.accountId)) {
      const recipient = recipientHash(key, update.recipient), recent = new Date(Date.now() - 60_000);
      const [row] = await db.select(receipt).from(communicationsLog).where(and(eq(communicationsLog.purpose, checkinPurpose),
        eq(communicationsLog.recipient, recipient), eq(communicationsLog.provider_message_id, update.id))).limit(1);
      if (!row) {
        const [pending] = await db.select(receipt).from(communicationsLog).where(and(eq(communicationsLog.purpose, checkinPurpose),
          eq(communicationsLog.recipient, recipient), eq(communicationsLog.status, "pending"), gt(communicationsLog.created_at, recent))).limit(1);
        if (pending) throw new Error("Wait for the check-in to be saved");
        continue;
      }
      if (!sameSender(row.metadata, sender)) continue;
      const known = await tellConsole(key, { type: "status", reference: update.id, status: update.status });
      if (known === 202 && row.sentAt && row.sentAt > recent) throw new Error("Wait for the console to save the check-in");
    }
  }
}
