import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";
import { and, desc, eq, gt, sql } from "drizzle-orm";
import { z } from "zod";
import { scheduledRelayDatabase } from "../scheduled-relay-db.js";
import { communicationsLog } from "../../shared/schema.js";
import { healthContactOptedOut } from "../services/vyvaHealthInbound.js";
import { legacyHealthSender, marketSender, senderForReceipt, senderMetadata, type WhatsAppSender } from "../lib/brainCoachWhatsAppRoutes.js";
import { checkinPreflight, checkinReply, checkinSend } from "../lib/checkinWhatsApp.js";
import { relayCheckin } from "./vyvaHealthCheckinRelay.js";

const purpose = "scheduled_studio_brain_coach";
const reportPurpose = "scheduled_brain_coach_progress_report";
const reportTemplateName = "vyva_brain_coach_progress_v1";
const summaryReportTemplateName = "vyva_brain_coach_progress_v2";
const summaryReportButton = "https://console.vyva.life/member/brain-coach/report#{{1}}";
export const scheduledOptOutPurpose = "scheduled_brain_coach_whatsapp_optout";
const optOutPurpose = scheduledOptOutPurpose;
const optInPurpose = "scheduled_brain_coach_whatsapp_optin";
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const ticket = z.string().regex(/^[a-f0-9]{64}$/);
const language = z.enum(["en_GB", "de", "es", "fr", "pt_PT"]);
const mode = z.enum(["touch", "voice", "dual"]);
const template = z.object({ mode, language }).strict();
const market = z.string().regex(/^[A-Z]{2}$/);
const routeKey = z.string().regex(/^[a-z0-9_]{1,60}$/);
const workspaceId = z.string().regex(/^workspace_[a-z0-9_]{12,64}$/);
const phone = z.string().regex(/^\+[1-9]\d{7,14}$/);
const invite = z.object({
  type: z.literal("invite"), occurrence: ticket, phone, workspaceId: workspaceId.optional(),
  template, market: market.optional(), transitionalMarket: market.optional(), senderRoute: routeKey.optional(), touch: ticket.optional(), voice: ticket.optional(),
}).strict();
const reportParameter = z.string().min(1).max(500).refine(value => !/[\r\n\t]| {5}/.test(value));
const report = z.object({
  type: z.literal("report"), occurrence: ticket, phone: z.string().regex(/^\+[1-9]\d{7,14}$/),
  language, market, transitionalMarket: market.optional(), senderRoute: routeKey,
  parameters: z.tuple([reportParameter, reportParameter, reportParameter, reportParameter]),
  reportFormat: z.literal("summary").optional(), reportLinkToken: ticket.optional(),
}).strict();
const input = z.discriminatedUnion("type", [
  checkinPreflight, checkinSend, checkinReply,
  z.object({ type: z.literal("report_preflight"), language, market, transitionalMarket: market.optional(),
    occurrence: ticket.optional(), phone: z.string().regex(/^\+[1-9]\d{7,14}$/).optional(), summary: z.literal(true).optional() }).strict(),
  report,
  z.object({ type: z.literal("route"), market }).strict(),
  z.object({ type: z.literal("preflight"), template, market: market.optional(), transitionalMarket: market.optional(),
    phone: phone.optional(), workspaceId: workspaceId.optional() }).strict(),
  invite,
  z.object({ type: z.literal("call_end"), voiceHash: ticket, callId: z.string().regex(/^wacid\.[\w+=/-]{1,250}$/) }).strict(),
  z.object({ type: z.literal("call"), ticket, callId: z.string().regex(/^wacid\.[\w+=/-]{1,250}$/),
    operation: z.enum(["pre_accept", "accept", "terminate"]), answer: z.string().startsWith("v=0").max(65536).optional() }).strict(),
]);
const templateName = ({ mode }: z.infer<typeof template>, sender: WhatsAppSender) =>
  mode === "voice" && sender.voiceTemplate ? sender.voiceTemplate : "vyva_brain_coach_" + mode + "_v1";

export function liveScheduledRelayKey() {
  const key = process.env.BC_LIVE_RELAY_SECRET;
  return process.env.VYVA_HEALTH_SCHEDULED_CALL_FORWARD_ENABLED === "1" && key && key.length >= 48 ? key : null;
}

export function recipientHash(key: string, phone: string) {
  return createHmac("sha256", key).update("scheduled-destination-v1:" + phone).digest("hex");
}

export async function saveScheduledMarketOptOut(key: string, phone: string, messageId: string, sender: WhatsAppSender) {
  const db = scheduledRelayDatabase();
  await db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${messageId}))`);
    const [existing] = await tx.select({ id: communicationsLog.id }).from(communicationsLog).where(and(
      eq(communicationsLog.purpose, optOutPurpose), eq(communicationsLog.provider_message_id, messageId))).limit(1);
    if (!existing) await tx.insert(communicationsLog).values({ purpose: optOutPurpose, recipient: recipientHash(key, phone),
      channel: "whatsapp", status: "accepted", provider_message_id: messageId, metadata: senderMetadata(sender) });
  });
}

export async function scheduledContactOptedOut(key: string, phone: string,
  scope?: { workspaceId: string; sender: WhatsAppSender }) {
  const db = scheduledRelayDatabase();
  if (await healthContactOptedOut(phone, undefined, db)) {
    if (!scope) return true;
    const temporaryConsent = sql`${communicationsLog.metadata}->>'consentScope'='scheduled_brain_coach_session'
      and case when jsonb_typeof(${communicationsLog.metadata}->'expiresEpochMs')='number'
        then (${communicationsLog.metadata}->>'expiresEpochMs')::numeric > ${Date.now()} else false end`;
    const [consent] = await db.select({ createdAt: communicationsLog.created_at }).from(communicationsLog).where(and(
      eq(communicationsLog.purpose, optInPurpose), eq(communicationsLog.status, "accepted"),
      eq(communicationsLog.recipient, recipientHash(key, phone)),
      sql`${communicationsLog.metadata}->>'workspaceId'=${scope.workspaceId}`,
      sql`${communicationsLog.metadata}->>'senderPhoneNumberId'=${scope.sender.phoneId}`,
      scope.sender.id === legacyHealthSender.id ? undefined : temporaryConsent
    )).orderBy(desc(communicationsLog.created_at)).limit(1);
    if (!consent || await healthContactOptedOut(phone, consent.createdAt, db)) return true;
  }
  const [record] = await db.select({ id: communicationsLog.id }).from(communicationsLog).where(and(
    eq(communicationsLog.purpose, optOutPurpose), eq(communicationsLog.recipient, recipientHash(key, phone)))).limit(1);
  return Boolean(record);
}

function receiptFor(voiceHash: string, minutes = 65) {
  return and(eq(communicationsLog.purpose, purpose), eq(communicationsLog.status, "accepted"),
    gt(communicationsLog.sent_at, new Date(Date.now() - minutes * 60000)),
    sql`${communicationsLog.metadata}->>'voiceHash'=${voiceHash}`);
}

export async function claimScheduledLiveCall(key: string, voiceTicket: string, callId: string, phone: string, incomingSender = legacyHealthSender) {
  const db = scheduledRelayDatabase();
  const recipient = recipientHash(key, phone);
  const voiceHash = digest(voiceTicket);
  const scope = and(receiptFor(voiceHash), eq(communicationsLog.recipient, recipient));
  const [record] = await db.select({ id: communicationsLog.id, metadata: communicationsLog.metadata }).from(communicationsLog).where(scope).limit(1);
  const pinned = senderForReceipt(record?.metadata);
  if (!record || pinned?.id !== incomingSender.id || pinned.accountId !== incomingSender.accountId || pinned.phoneId !== incomingSender.phoneId) return false;
  const workspace = workspaceId.safeParse((record.metadata as { workspaceId?: unknown } | null)?.workspaceId);
  if (await scheduledContactOptedOut(key, phone, workspace.success ? { workspaceId: workspace.data, sender: incomingSender } : undefined)) return false;
  const [claimed] = await db.update(communicationsLog).set({
    metadata: sql`${communicationsLog.metadata} || jsonb_build_object('callId', ${callId}::text)`,
  }).where(and(scope,
    sql`(${communicationsLog.metadata}->>'callId' is null or ${communicationsLog.metadata}->>'callId'=${callId})`))
    .returning({ id: communicationsLog.id });
  return Boolean(claimed);
}

export function scheduledInviteBody(request: z.infer<typeof invite>, sender = legacyHealthSender) {
  const { phone, template, touch, voice } = request;
  if (Boolean(touch) !== (template.mode !== "voice") || Boolean(voice) !== (template.mode !== "touch")) return null;
  const components = [];
  if (touch) components.push({ type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: touch }] });
  if (voice) components.push({ type: "button", sub_type: "voice_call", index: touch ? "1" : "0", parameters: [
    { type: "ttl_minutes", ttl_minutes: 60 }, { type: "payload", payload: "bc1_" + voice },
  ] });
  return { messaging_product: "whatsapp", to: phone.slice(1), type: "template",
    template: { name: templateName(template, sender), language: { code: template.language }, components } };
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
  try { parsed = input.safeParse(JSON.parse(req.body.toString("utf8"))); } catch {
    res.setHeader("x-vyva-relay-error-code", "invalid_request");
    return res.sendStatus(400);
  }
  if (!parsed.success) {
    res.setHeader("x-vyva-relay-error-code", "invalid_request");
    return res.sendStatus(400);
  }
  const operation = parsed.data;
  // Never log a phone, provider identifier, token, signed body, or raw exception.
  let stage = "relay_operation";
  const diagnostic = (status: number, code: string, provider?: { status: number; code?: number; subcode?: number }) => {
    res.setHeader("x-vyva-relay-error-code", code);
    console.warn("[brain-coach-relay]", {
      operation: operation.type, status, code, stage,
      ...(operation.type === "invite" ? { occurrence: operation.occurrence } : {}),
      ...(provider ? { provider } : {}),
    });
  };
  const reject = (status: number, code: string, provider?: { status: number; code?: number; subcode?: number }) => {
    diagnostic(status, code, provider);
    return res.sendStatus(status);
  };
  const graph = (sender: WhatsAppSender, path: string, payload?: object) => fetch("https://graph.facebook.com/v27.0/" + path, {
    method: payload ? "POST" : "GET",
    headers: { authorization: "Bearer " + process.env[sender.tokenEnv], "content-type": "application/json" },
    ...(payload ? { body: JSON.stringify(payload) } : {}), redirect: "error", signal: AbortSignal.timeout(6000),
  });
  try {
    if (operation.type === "checkin_preflight" || operation.type === "checkin" || operation.type === "checkin_reply")
      return await relayCheckin(operation, res, { graph, recipientFor: phone => recipientHash(key, phone), optedOut: phone => scheduledContactOptedOut(key, phone) });
    stage = "database_selection";
    const db = scheduledRelayDatabase();
    stage = "relay_operation";
    if (operation.type === "report_preflight" || operation.type === "report") {
      if (Boolean(operation.occurrence) !== Boolean(operation.phone)) return res.sendStatus(400);
      if (operation.type === "report" && (Boolean(operation.reportFormat) !== Boolean(operation.reportLinkToken) ||
          (operation.reportFormat === "summary" && !/^\d{1,8}$/.test(operation.parameters[0])))) return res.sendStatus(400);
      // A retry must be able to recover an accepted receipt during a provider
      // outage, even after the report template or sender has been retired.
      if (operation.occurrence && operation.phone) {
        const [prior] = await db.select({ status: communicationsLog.status, recipient: communicationsLog.recipient,
          provider: communicationsLog.provider_message_id, metadata: communicationsLog.metadata })
          .from(communicationsLog).where(and(eq(communicationsLog.purpose, reportPurpose),
            sql`${communicationsLog.metadata}->>'occurrence'=${operation.occurrence}`)).limit(1);
        if (prior) {
          const pinned = (prior.metadata as { senderRoute?: string } | null)?.senderRoute;
          if (!pinned || prior.recipient !== recipientHash(key, operation.phone) ||
            (operation.type === "report" && pinned !== operation.senderRoute)) return res.sendStatus(403);
          if (prior.status === "accepted" && prior.provider?.startsWith("wamid."))
            return operation.type === "report" ? res.json({ messages: [{ id: prior.provider }] })
              : res.json({ ready: true, senderRoute: pinned, acceptedId: prior.provider });
          return operation.type === "report" ? res.sendStatus(409) : res.json({ state: "pending" });
        }
      }
      const sender = marketSender(operation.market, process.env, operation.transitionalMarket);
      if (!sender || !process.env[sender.tokenEnv] || !process.env[sender.appSecretEnv] || !process.env[sender.verifyTokenEnv])
        return res.sendStatus(503);
      const approved = async (name: string) => {
        const query = new URLSearchParams({ name, fields: name === summaryReportTemplateName ? "name,status,language,category,components" : "name,status,language,category",
          language: JSON.stringify([operation.language]), limit: "100" });
        const templates = await graph(sender, sender.accountId + "/message_templates?" + query.toString());
        const result = await templates.json() as { data?: { name: string; language: string; status: string; category: string; components?: { type: string; buttons?: { type: string; url?: string }[] }[] }[] };
        return templates.ok && result.data?.some(row => row.name === name && row.language === operation.language && row.status === "APPROVED" && row.category === "UTILITY" &&
          (name !== summaryReportTemplateName || row.components?.some(component => component.type === "BUTTONS" && component.buttons?.length === 1 && component.buttons[0].type === "URL" && component.buttons[0].url === summaryReportButton)));
      };
      const requestedSummary = operation.type === "report_preflight" ? operation.summary === true : operation.reportFormat === "summary";
      const summaryReady = requestedSummary && await approved(summaryReportTemplateName).catch(() => false);
      if (operation.type === "report" && requestedSummary && !summaryReady) return res.sendStatus(503);
      if (!summaryReady && !await approved(reportTemplateName)) return res.sendStatus(503);
      if (operation.type === "report_preflight") return res.json({ ready: true, senderRoute: sender.id, ...(summaryReady ? { reportFormat: "summary" } : {}) });
      if (sender.id !== operation.senderRoute || await scheduledContactOptedOut(key, operation.phone)) return res.sendStatus(403);
      const recipient = recipientHash(key, operation.phone);
      const claim = await db.transaction(async tx => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${operation.occurrence}))`);
        const [prior] = await tx.select({ id: communicationsLog.id, status: communicationsLog.status,
          recipient: communicationsLog.recipient, provider: communicationsLog.provider_message_id, metadata: communicationsLog.metadata })
          .from(communicationsLog).where(and(eq(communicationsLog.purpose, reportPurpose),
            sql`${communicationsLog.metadata}->>'occurrence'=${operation.occurrence}`)).limit(1);
        if (prior) return prior.status === "accepted" && prior.recipient === recipient &&
          senderForReceipt(prior.metadata)?.id === sender.id && prior.provider?.startsWith("wamid.")
          ? { accepted: prior.provider } : null;
        const [row] = await tx.insert(communicationsLog).values({
          purpose: reportPurpose, recipient, channel: "whatsapp", status: "pending",
          metadata: { occurrence: operation.occurrence, ...senderMetadata(sender), senderMarket: operation.market, ...(summaryReady ? { reportFormat: "summary" } : {}) },
        }).returning({ id: communicationsLog.id });
        return { claimed: row.id };
      });
      if (!claim) return res.sendStatus(409);
      if ("accepted" in claim) return res.json({ messages: [{ id: claim.accepted }] });
      const delivered = await graph(sender, sender.phoneId + "/messages", {
        messaging_product: "whatsapp", to: operation.phone.slice(1), type: "template",
        template: { name: summaryReady ? summaryReportTemplateName : reportTemplateName, language: { code: operation.language }, components: [
          { type: "body", parameters: (summaryReady ? operation.parameters.slice(0, 1) : operation.parameters).map(text => ({ type: "text", text })) },
          ...(summaryReady ? [{ type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: operation.reportLinkToken }] }] : []),
        ] },
      });
      const body = await delivered.json() as { messages?: { id?: string; message_status?: string }[] };
      const message = body.messages?.[0];
      if (!delivered.ok || !message?.id?.startsWith("wamid.") ||
        (message.message_status && message.message_status !== "accepted")) return res.sendStatus(502);
      await db.update(communicationsLog).set({ status: "accepted", provider_message_id: message.id, sent_at: new Date() })
        .where(eq(communicationsLog.id, claim.claimed));
      return res.json({ messages: [message] });
    }
    if (operation.type === "route" || operation.type === "preflight") {
      stage = "sender_resolution";
      const sender = marketSender(operation.market,process.env,"transitionalMarket" in operation ? operation.transitionalMarket : undefined);
      if (!sender || !process.env[sender.tokenEnv] || (operation.market && (!process.env[sender.appSecretEnv] || !process.env[sender.verifyTokenEnv]))) return reject(503, "sender_unavailable");
      if (operation.type === "route") return res.json({ ready: true, senderRoute: sender.id });
      if (Boolean(operation.phone) !== Boolean(operation.workspaceId)) return reject(400, "invalid_request");
      stage = "consent_check";
      if (operation.phone && operation.workspaceId &&
          await scheduledContactOptedOut(key, operation.phone, { workspaceId: operation.workspaceId, sender })) {
        diagnostic(403, "recipient_opted_out");
        return res.status(403).json({ code: "recipient_opted_out" });
      }
      stage = "provider_preflight";
      const name = templateName(operation.template, sender);
      const query = new URLSearchParams({ name, language: JSON.stringify([operation.template.language]),
        fields: "name,status,language,category", limit: "100" });
      const [templates, settings] = await Promise.all([
        graph(sender, sender.accountId + "/message_templates?" + query.toString()),
        operation.template.mode === "touch" ? Promise.resolve(null) : graph(sender, sender.phoneId + "/settings"),
      ]);
      const result = await templates.json() as { data?: { name: string; language: string; status: string; category: string }[] };
      if (!templates.ok || !result.data?.some(row => row.name === name && row.language === operation.template.language &&
        row.status === "APPROVED" && row.category === "UTILITY")) return reject(503, "template_unavailable", { status: templates.status });
      if (settings) {
        const value = await settings.json() as { calling?: { status?: string; call_icon_visibility?: string } };
        if (!settings.ok || value.calling?.status !== "ENABLED" || value.calling.call_icon_visibility !== "DISABLE_ALL")
          return reject(503, "calling_unavailable", { status: settings.status });
      }
      return res.json(operation.market ? { ready: true, senderRoute: sender.id } : { ready: true });
    }
    if (operation.type === "call_end") {
      // Only a signed caller with the claimed call ID and occurrence hash can end this call.
      const [row] = await db.select({ id: communicationsLog.id, metadata: communicationsLog.metadata })
        .from(communicationsLog).where(and(receiptFor(operation.voiceHash, 180),
          sql`${communicationsLog.metadata}->>'callId'=${operation.callId}`)).limit(1);
      const sender = senderForReceipt(row?.metadata);
      if (!row || !sender || !process.env[sender.tokenEnv]) return res.sendStatus(403);
      if ((row.metadata as { callTerminatedAt?: string } | null)?.callTerminatedAt) return res.json({ success: true });
      const response = await graph(sender, sender.phoneId + "/calls", {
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
      const [row] = await db.select({ id: communicationsLog.id, metadata: communicationsLog.metadata }).from(communicationsLog).where(and(receiptFor(digest(operation.ticket)),
        sql`${communicationsLog.metadata}->>'callId'=${operation.callId}`)).limit(1);
      const sender = senderForReceipt(row?.metadata);
      if (!row || !sender || !process.env[sender.tokenEnv]) return res.sendStatus(403);
      const response = await graph(sender, sender.phoneId + "/calls", {
        messaging_product: "whatsapp", call_id: operation.callId, action: operation.operation,
        ...(operation.answer ? { session: { sdp_type: "answer", sdp: operation.answer } } : {}),
      });
      const result = await response.json() as { success?: boolean };
      return response.ok && result.success === true ? res.json({ success: true }) : res.sendStatus(502);
    }
    stage = "sender_resolution";
    const sender = marketSender(operation.market,process.env,"transitionalMarket" in operation ? operation.transitionalMarket : undefined);
    if (!sender || !process.env[sender.tokenEnv] || (operation.market && (!process.env[sender.appSecretEnv] || !process.env[sender.verifyTokenEnv]))) return reject(503, "sender_unavailable");
    if (operation.market && operation.senderRoute !== sender.id) return reject(503, "sender_route_mismatch");
    const body = scheduledInviteBody(operation, sender);
    if (!body) return reject(400, "invalid_invite");
    stage = "consent_check";
    if (await scheduledContactOptedOut(key, operation.phone, operation.workspaceId ? { workspaceId: operation.workspaceId, sender } : undefined)) {
      diagnostic(403, "recipient_opted_out");
      return res.status(403).json({ code: "recipient_opted_out" });
    }
    stage = "occurrence_claim";
    const claimed = await db.transaction(async tx => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${operation.occurrence}))`);
      const [prior] = await tx.select({ id: communicationsLog.id }).from(communicationsLog).where(and(
        eq(communicationsLog.purpose, purpose), sql`${communicationsLog.metadata}->>'occurrence'=${operation.occurrence}`)).limit(1);
      if (prior) return null;
      const [row] = await tx.insert(communicationsLog).values({
        purpose, recipient: recipientHash(key, operation.phone), channel: "whatsapp", status: "pending",
        metadata: { occurrence: operation.occurrence, ...senderMetadata(sender), ...(operation.workspaceId ? { workspaceId: operation.workspaceId } : {}), ...(operation.market ? { senderMarket: operation.market, ...(operation.transitionalMarket ? { transitionalMarket: operation.transitionalMarket } : {}) } : {}), ...(operation.voice ? { voiceHash: digest(operation.voice) } : {}) },
      }).returning({ id: communicationsLog.id });
      return row;
    });
    if (!claimed) return reject(409, "occurrence_already_claimed");
    stage = "provider_submission";
    const delivered = await graph(sender, sender.phoneId + "/messages", body);
    const result = await delivered.json() as { messages?: { id?: string; message_status?: string }[]; error?: { code?: number; error_subcode?: number } };
    const message = result.messages?.[0];
    if (!delivered.ok || !message?.id?.startsWith("wamid.") ||
      (message.message_status && message.message_status !== "accepted")) return reject(502, "provider_acceptance_unconfirmed", {
        status: delivered.status,
        ...(Number.isSafeInteger(result.error?.code) ? { code: result.error?.code } : {}),
        ...(Number.isSafeInteger(result.error?.error_subcode) ? { subcode: result.error?.error_subcode } : {}),
      });
    stage = "receipt_persistence";
    await db.update(communicationsLog).set({ status: "accepted", provider_message_id: message.id, sent_at: new Date() })
      .where(eq(communicationsLog.id, claimed.id));
    return res.json({ messages: [message] });
  } catch (error) {
    // Drizzle wraps database errors in cause; inspect only known signatures.
    let poolExhausted = false;
    let cause: unknown = error;
    for (let depth = 0; depth < 3 && cause instanceof Error; depth++) {
      if (cause.message.includes("EMAXCONNSESSION")) poolExhausted = true;
      cause = cause.cause;
    }
    return reject(503, poolExhausted ? "database_pool_exhausted" : `relay_${stage}_failed`);
  }
}
