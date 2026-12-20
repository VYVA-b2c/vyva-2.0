import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";
import { and, eq, gt, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db.js";
import { communicationsLog } from "../../shared/schema.js";
import { healthContactOptedOut } from "../services/vyvaHealthInbound.js";

const waba = "1154439700568227";
const sender = "1415540394986232";
const purpose = "scheduled_studio_brain_coach";
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const ticket = z.string().regex(/^[a-f0-9]{64}$/);
const language = z.enum(["en_GB", "de", "es", "fr", "pt_PT"]);
const mode = z.enum(["touch", "voice", "dual"]);
const template = z.object({ mode, language }).strict();
const invite = z.object({
  type: z.literal("invite"), occurrence: ticket, phone: z.string().regex(/^\+[1-9]\d{7,14}$/),
  template, touch: ticket.optional(), voice: ticket.optional(),
}).strict();
const input = z.discriminatedUnion("type", [
  z.object({ type: z.literal("preflight"), template }).strict(),
  invite,
  z.object({ type: z.literal("call_end"), voiceHash: ticket, callId: z.string().regex(/^wacid\.[\w+=/-]{1,250}$/) }).strict(),
  z.object({ type: z.literal("call"), ticket, callId: z.string().regex(/^wacid\.[\w+=/-]{1,250}$/),
    operation: z.enum(["pre_accept", "accept", "terminate"]), answer: z.string().startsWith("v=0").max(65536).optional() }).strict(),
]);
const templateName = ({ mode }: z.infer<typeof template>) => "vyva_brain_coach_" + mode + "_v1";

export function liveScheduledRelayKey() {
  const key = process.env.BC_LIVE_RELAY_SECRET;
  return process.env.VYVA_HEALTH_SCHEDULED_CALL_FORWARD_ENABLED === "1" && key && key.length >= 48 ? key : null;
}

function recipientHash(key: string, phone: string) {
  return createHmac("sha256", key).update("scheduled-destination-v1:" + phone).digest("hex");
}

function receiptFor(voiceHash: string, minutes = 65) {
  return and(eq(communicationsLog.purpose, purpose), eq(communicationsLog.status, "accepted"),
    gt(communicationsLog.sent_at, new Date(Date.now() - minutes * 60000)),
    sql`${communicationsLog.metadata}->>'voiceHash'=${voiceHash}`);
}

export async function claimScheduledLiveCall(key: string, voiceTicket: string, callId: string, phone: string) {
  const recipient = recipientHash(key, phone);
  const voiceHash = digest(voiceTicket);
  const scope = and(receiptFor(voiceHash), eq(communicationsLog.recipient, recipient));
  const [record] = await db.select({ id: communicationsLog.id }).from(communicationsLog).where(scope).limit(1);
  if (!record) return false;
  if (await healthContactOptedOut(phone)) return false;
  const [claimed] = await db.update(communicationsLog).set({
    metadata: sql`${communicationsLog.metadata} || jsonb_build_object('callId', ${callId}::text)`,
  }).where(and(scope,
    sql`(${communicationsLog.metadata}->>'callId' is null or ${communicationsLog.metadata}->>'callId'=${callId})`))
    .returning({ id: communicationsLog.id });
  return Boolean(claimed);
}

export function scheduledInviteBody(request: z.infer<typeof invite>) {
  const { phone, template, touch, voice } = request;
  if (Boolean(touch) !== (template.mode !== "voice") || Boolean(voice) !== (template.mode !== "touch")) return null;
  const components = [];
  if (touch) components.push({ type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: touch }] });
  if (voice) components.push({ type: "button", sub_type: "voice_call", index: touch ? "1" : "0", parameters: [
    { type: "ttl_minutes", ttl_minutes: 60 }, { type: "payload", payload: "bc1_" + voice },
  ] });
  return { messaging_product: "whatsapp", to: phone.slice(1), type: "template",
    template: { name: templateName(template), language: { code: template.language }, components } };
}

export async function postScheduledLive(req: Request, res: Response) {
  res.setHeader("Cache-Control", "no-store");
  const key = liveScheduledRelayKey();
  const stamp = req.get("x-vyva-live-time") ?? "";
  const signature = req.get("x-vyva-live-signature") ?? "";
  if (!key || !Buffer.isBuffer(req.body) || !/^\d{13}$/.test(stamp) || Math.abs(Date.now() - Number(stamp)) >= 30000 ||
      !/^[a-f0-9]{64}$/.test(signature)) return res.sendStatus(401);
  const expected = createHmac("sha256", key).update("scheduled-live-v1\n" + stamp + "\n").update(req.body).digest();
  if (!timingSafeEqual(expected, Buffer.from(signature, "hex"))) return res.sendStatus(401);
  let parsed;
  try { parsed = input.safeParse(JSON.parse(req.body.toString("utf8"))); } catch { return res.sendStatus(400); }
  const token = process.env.META_VYVA_HEALTH_ACCESS_TOKEN;
  if (!parsed.success) return res.sendStatus(400);
  if (!token) return res.sendStatus(503);
  const operation = parsed.data;
  const graph = (path: string, payload?: object) => fetch("https://graph.facebook.com/v27.0/" + path, {
    method: payload ? "POST" : "GET",
    headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    ...(payload ? { body: JSON.stringify(payload) } : {}), redirect: "error", signal: AbortSignal.timeout(6000),
  });
  try {
    if (operation.type === "preflight") {
      const name = templateName(operation.template);
      const [templates, settings] = await Promise.all([
        graph(waba + "/message_templates?name=" + name + "&fields=name,status,language,category&limit=100"),
        operation.template.mode === "touch" ? Promise.resolve(null) : graph(sender + "/settings"),
      ]);
      const result = await templates.json() as { data?: { name: string; language: string; status: string; category: string }[] };
      if (!templates.ok || !result.data?.some(row => row.name === name && row.language === operation.template.language &&
        row.status === "APPROVED" && row.category === "UTILITY")) return res.sendStatus(503);
      if (settings) {
        const value = await settings.json() as { calling?: { status?: string; call_icon_visibility?: string } };
        if (!settings.ok || value.calling?.status !== "ENABLED" || value.calling.call_icon_visibility !== "DISABLE_ALL")
          return res.sendStatus(503);
      }
      return res.json({ ready: true });
    }
    if (operation.type === "call_end") {
      // Only a signed caller with the claimed call ID and occurrence hash can end this call.
      const [row] = await db.select({ id: communicationsLog.id, metadata: communicationsLog.metadata })
        .from(communicationsLog).where(and(receiptFor(operation.voiceHash, 180),
          sql`${communicationsLog.metadata}->>'callId'=${operation.callId}`)).limit(1);
      if (!row) return res.sendStatus(403);
      if ((row.metadata as { callTerminatedAt?: string } | null)?.callTerminatedAt) return res.json({ success: true });
      const response = await graph(sender + "/calls", {
        messaging_product: "whatsapp", call_id: operation.callId, action: "terminate",
      });
      const result = await response.json() as { success?: boolean };
      if (!response.ok || result.success !== true) return res.sendStatus(502);
      await db.update(communicationsLog).set({ metadata: sql`${communicationsLog.metadata} || jsonb_build_object('callTerminatedAt', ${new Date().toISOString()}::text)` })
        .where(eq(communicationsLog.id, row.id));
      return res.json({ success: true });
    }
    if (operation.type === "call") {
      if (Boolean(operation.answer) !== (operation.operation !== "terminate")) return res.sendStatus(400);
      const [row] = await db.select({ id: communicationsLog.id }).from(communicationsLog).where(and(receiptFor(digest(operation.ticket)),
        sql`${communicationsLog.metadata}->>'callId'=${operation.callId}`)).limit(1);
      if (!row) return res.sendStatus(403);
      const response = await graph(sender + "/calls", {
        messaging_product: "whatsapp", call_id: operation.callId, action: operation.operation,
        ...(operation.answer ? { session: { sdp_type: "answer", sdp: operation.answer } } : {}),
      });
      const result = await response.json() as { success?: boolean };
      return response.ok && result.success === true ? res.json({ success: true }) : res.sendStatus(502);
    }
    const body = scheduledInviteBody(operation);
    if (!body) return res.sendStatus(400);
    if (await healthContactOptedOut(operation.phone)) return res.sendStatus(403);
    const claimed = await db.transaction(async tx => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${operation.occurrence}))`);
      const [prior] = await tx.select({ id: communicationsLog.id }).from(communicationsLog).where(and(
        eq(communicationsLog.purpose, purpose), sql`${communicationsLog.metadata}->>'occurrence'=${operation.occurrence}`)).limit(1);
      if (prior) return null;
      const [row] = await tx.insert(communicationsLog).values({
        purpose, recipient: recipientHash(key, operation.phone), channel: "whatsapp", status: "pending",
        metadata: { occurrence: operation.occurrence, ...(operation.voice ? { voiceHash: digest(operation.voice) } : {}) },
      }).returning({ id: communicationsLog.id });
      return row;
    });
    if (!claimed) return res.sendStatus(409);
    const delivered = await graph(sender + "/messages", body);
    const result = await delivered.json() as { messages?: { id?: string; message_status?: string }[] };
    const message = result.messages?.[0];
    if (!delivered.ok || !message?.id?.startsWith("wamid.") ||
      (message.message_status && message.message_status !== "accepted")) return res.sendStatus(502);
    await db.update(communicationsLog).set({ status: "accepted", provider_message_id: message.id, sent_at: new Date() })
      .where(eq(communicationsLog.id, claimed.id));
    return res.json({ messages: [message] });
  } catch {
    return res.sendStatus(503);
  }
}
