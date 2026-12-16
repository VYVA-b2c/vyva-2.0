import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db.js";
import { communicationsLog } from "../../shared/schema.js";
import { assertHealthContactNotOptedOut } from "../services/vyvaHealthInbound.js";

const accountId = "1154439700568227";
const sender = "1415540394986232";
import { privateDual, matchesPrivateButtons } from "./privateDual.js";
import { scheduledInviteBody } from "./vyvaHealthScheduledLive.js";
const commitment = z.string().regex(/^[a-f0-9]{64}$/).optional();
const purpose = "scheduled_studio_brain_coach_qa";
const sha = (value: string) => createHash("sha256").update(value).digest();
const callId = z.string().regex(/^wacid\.[\w+=/-]{1,250}$/);
const answer = z.string().startsWith("v=0").max(65536);
const action = z.discriminatedUnion("type", [
  z.object({ type: z.literal("preflight"), commitment }).strict(),
  z.object({ type: z.literal("invite"), commitment }).strict(),
  z.object({ type: z.literal("call"), callId, operation: z.enum(["pre_accept", "accept", "terminate"]), answer: answer.optional() }),
]);

export function scheduledQaPermit() {
  const token = process.env.VYVA_PRIVATE_CALL_QA_TOKEN;
  const phone = process.env.VYVA_PRIVATE_CALL_TESTER;
  const schedule = process.env.VYVA_SCHEDULED_QA_TICKET;
  const due = Date.parse(process.env.VYVA_SCHEDULED_QA_DUE ?? "");
  const now = Date.now();
  if (!token || token.length < 48 || !phone || !/^[1-9]\d{7,14}$/.test(phone) ||
      !schedule || !/^[a-f0-9]{64}$/.test(schedule) || !Number.isFinite(due) ||
      now < due - 300000 || now > due + 95 * 60000) return null;
  return { token, phone, schedule, due };
}

function validReadinessProof(req: Request, ticket: string) {
  const stamp = req.get("x-vyva-qa-time") ?? "";
  const signature = req.get("x-vyva-qa-readiness") ?? "";
  if (!/^\d{13}$/.test(stamp) || Math.abs(Date.now() - Number(stamp)) >= 30000 ||
      !/^[a-f0-9]{64}$/.test(signature)) return false;
  const expected = createHmac("sha256", ticket).update("scheduled-qa-readiness-v1:" + stamp).digest();
  return timingSafeEqual(Buffer.from(signature, "hex"), expected);
}

export async function postScheduledQa(req: Request, res: Response) {
  res.setHeader("Cache-Control", "no-store");
  const permit = scheduledQaPermit();
  if (!permit) return res.sendStatus(401);
  const authorised = timingSafeEqual(sha(req.get("authorization") ?? ""), sha("Bearer " + permit.token));
  if (!authorised && !(req.body?.type === "preflight" && validReadinessProof(req, permit.schedule))) return res.sendStatus(401);
  const parsed = action.safeParse(req.body);
  const token = process.env.META_VYVA_HEALTH_ACCESS_TOKEN;
  if (!parsed.success || !token) return res.sendStatus(400);
  const input = parsed.data;
  const recipient = "+" + permit.phone;
  const dual = process.env.VYVA_SCHEDULED_QA_MODE === "dual"
    ? privateDual(permit.token,permit.schedule,recipient,permit.due) : null;
  if (input.type !== "call" && (dual?.commitment !== input.commitment || (dual && !authorised)))
    return res.sendStatus(403);
  const template = dual ? "vyva_brain_coach_dual_v1" : "vyva_brain_coach_voice_v1";
  const scheduledTicketHash = sha(permit.schedule).toString("hex");
  const scope = and(eq(communicationsLog.purpose, purpose), eq(communicationsLog.recipient, recipient),
    sql`${communicationsLog.metadata}->>'scheduledTicketHash'=${scheduledTicketHash}`);
  const headers = { authorization: "Bearer " + token, "content-type": "application/json" };
  const graph = (path: string, body?: unknown) => fetch("https://graph.facebook.com/v27.0/" + path, {
    headers, method: body ? "POST" : "GET", ...(body ? { body: JSON.stringify(body) } : {}),
    redirect: "error", signal: AbortSignal.timeout(6000),
  });
  let phase = "opt_out";
  try {
    await assertHealthContactNotOptedOut(recipient);
    if (input.type === "preflight" || (dual && input.type === "invite")) {
      phase = "meta_read";
      const [settings, templates] = await Promise.all([
        graph(sender + "/settings"),
        graph(accountId + "/message_templates?name=" + template + "&fields=name,status,language,category,components&limit=100"),
      ]);
      const current = await settings.json() as { calling?: { status?: string; call_icon_visibility?: string } };
      const approved = await templates.json() as { data?: { name: string; language: string; status: string; category: string; components?: unknown }[] };
      if (!settings.ok) return res.status(503).json({ reason: "meta_settings_http", status: settings.status });
      if (current.calling?.status !== "ENABLED" || current.calling.call_icon_visibility !== "DISABLE_ALL")
        return res.status(503).json({ reason: "meta_calling_settings" });
      if (!templates.ok) return res.status(503).json({ reason: "meta_templates_http", status: templates.status });
      if (!approved.data?.some(row => row.name === template && row.language === "en_GB" &&
        row.category === "UTILITY" && row.status === "APPROVED" && (!dual || matchesPrivateButtons(row.components))))
        return res.status(503).json({ reason: "meta_template_not_approved" });
      if (input.type === "preflight") return res.json({ ready: true, ...(dual ? {commitment:dual.commitment} : {}) });
    }
    if (input.type === "call") {
      const [row] = await db.select({ id: communicationsLog.id }).from(communicationsLog).where(and(scope,
        eq(communicationsLog.status, "accepted"), sql`${communicationsLog.metadata}->>'scheduledCallId'=${input.callId}`)).limit(1);
      if (!row || (input.operation !== "terminate" && !input.answer)) return res.sendStatus(403);
      const response = await graph(sender + "/calls", {
        messaging_product: "whatsapp", call_id: input.callId, action: input.operation,
        ...(input.answer ? { session: { sdp_type: "answer", sdp: input.answer } } : {}),
      });
      const result = await response.json() as { success?: boolean };
      return response.ok && result.success === true ? res.json({ success: true }) : res.sendStatus(502);
    }
    if (Date.now() < permit.due || Date.now() >= permit.due + 10 * 60000) return res.sendStatus(409);
    const row = await db.transaction(async tx => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${purpose}))`);
      const [prior] = await tx.select({ id: communicationsLog.id }).from(communicationsLog).where(scope).limit(1);
      if (prior) return null;
      const [reserved] = await tx.insert(communicationsLog).values({
        purpose, recipient, channel: "whatsapp", status: "pending",
        metadata: { scheduledTicketHash },
      }).returning({ id: communicationsLog.id });
      return reserved;
    });
    if (!row) return res.sendStatus(409);
    const body = scheduledInviteBody({type:"invite",occurrence:scheduledTicketHash,phone:recipient,
      template:{mode:dual?"dual":"voice",language:"en_GB"},voice:permit.schedule,touch:dual?.touch});
    if(!body) return res.sendStatus(409);
    const reply = await graph(sender + "/messages", body);
    const result = await reply.json() as { messages?: { id?: string; message_status?: string }[] };
    const message = result.messages?.[0];
    if (!reply.ok || !message?.id?.startsWith("wamid.") ||
      (message.message_status && message.message_status !== "accepted")) return res.sendStatus(502);
    await db.update(communicationsLog).set({ status: "accepted", provider_message_id: message.id, sent_at: new Date() })
      .where(eq(communicationsLog.id, row.id));
    return res.json({ messages: [message] });
  } catch (error) {
    if (input.type === "preflight") {
      const reason = error instanceof Error && error.name === "TimeoutError" ? "meta_timeout" : phase;
      return res.status(503).json({ reason });
    }
    return res.sendStatus(503);
  }
}

export async function claimScheduledQaCall(ticket: string, id: string, phone: string) {
  const permit = scheduledQaPermit();
  if (!permit || phone !== permit.phone || !timingSafeEqual(sha(ticket), sha(permit.schedule))) return null;
  const ticketHash = sha(permit.schedule).toString("hex");
  const [row] = await db.update(communicationsLog)
    .set({ metadata: { scheduledTicketHash: ticketHash, scheduledCallId: id } })
    .where(and(eq(communicationsLog.purpose, purpose), eq(communicationsLog.recipient, "+" + phone),
      eq(communicationsLog.status, "accepted"), sql`${communicationsLog.metadata}->>'scheduledTicketHash'=${ticketHash}`,
      sql`(${communicationsLog.metadata}->>'scheduledCallId' is null or ${communicationsLog.metadata}->>'scheduledCallId'=${id})`))
    .returning({ id: communicationsLog.id });
  return row ? permit : null;
}
