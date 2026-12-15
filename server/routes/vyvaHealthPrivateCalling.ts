import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";
import { and, desc, eq, inArray, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db.js";
import { communicationsLog } from "../../shared/schema.js";
import { openQaStudio, privateCallMaximumAgeMs, qaCallPurpose, qaInviteForCall, qaInvitePurpose } from "./vyvaHealthWhatsAppQa.js";
import { claimScheduledQaCall, scheduledQaPermit } from "./vyvaHealthScheduledQa.js";
import { claimScheduledLiveCall, liveScheduledRelayKey } from "./vyvaHealthScheduledLive.js";

const accountId = "1154439700568227";
const phoneId = "1415540394986232";
const purpose = "private_studio_brain_coach_call";
const sdp = z.string().startsWith("v=0").max(30_000);
const calls = z.object({ object: z.literal("whatsapp_business_account"), entry: z.array(z.object({
  id: z.string(), changes: z.array(z.object({ field: z.string(), value: z.unknown() })),
})) });
const offer = z.object({
  id: z.string().regex(/^wacid\.[\w+=/-]{1,250}$/), from: z.string().regex(/^\+?\d{7,15}$/),
  event: z.literal("connect"), direction: z.literal("USER_INITIATED").optional(),
  cta_payload: z.string().max(512).optional(),
  timestamp: z.string().regex(/^\d{10}$/), session: z.object({ sdp_type: z.literal("offer"), sdp }),
});
const callValue = z.object({ metadata: z.object({ phone_number_id: z.literal(phoneId) }), calls: z.array(z.unknown()) });
const studioAnswer = z.object({ answer: sdp });

function equal(a: string, b: string) {
  return timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());
}

export function privateInboundOffers(payload: unknown, tester: string, now = Date.now()) {
  const parsed = calls.safeParse(payload);
  const matching = new Map<string, z.infer<typeof offer>>();
  if (!parsed.success || !/^\d{7,15}$/.test(tester)) return matching;
  for (const entry of parsed.data.entry) {
    if (entry.id !== accountId) continue;
    for (const change of entry.changes) {
      if (change.field !== "calls") continue;
      const value = callValue.safeParse(change.value);
      if (!value.success) continue;
      for (const candidate of value.data.calls) {
        const call = offer.safeParse(candidate);
        if (!call.success || call.data.cta_payload?.startsWith("bc1_") || call.data.from.replace(/^\+/, "") !== tester) continue;
        const age = now - Number(call.data.timestamp) * 1000;
        if (age >= -5000 && age <= privateCallMaximumAgeMs) matching.set(call.data.id, call.data);
      }
    }
  }
  return matching;
}

export async function forwardScheduledCallingOffers(payload: unknown, secret: string, send = globalThis.fetch) {
  const live = process.env.VYVA_HEALTH_SCHEDULED_CALL_FORWARD_ENABLED === "1";
  const liveKey = liveScheduledRelayKey();
  const qa = scheduledQaPermit();
  if (!live && !qa) return false;
  const parsed = calls.safeParse(payload);
  if (!parsed.success) return false;
  const scheduled = [];
  let qaForwarded = false;
  for (const entry of parsed.data.entry) {
    if (entry.id !== accountId) continue;
    for (const change of entry.changes) {
      if (change.field !== "calls") continue;
      const value = callValue.safeParse(change.value);
      if (!value.success) continue;
      for (const candidate of value.data.calls) {
        const call = offer.safeParse(candidate);
        if (!call.success || call.data.direction !== "USER_INITIATED" ||
            !/^bc1_[a-f0-9]{64}$/.test(call.data.cta_payload ?? "")) continue;
        const ticket = call.data.cta_payload?.slice(4);
        if (qa && ticket === qa.schedule) {
          const age = Date.now() - Number(call.data.timestamp) * 1000;
          if (age >= -5000 && age <= privateCallMaximumAgeMs &&
              await claimScheduledQaCall(ticket, call.data.id, call.data.from.replace(/^\+/, ""))) {
            await forwardScheduledEnvelope([call.data], qa.token, "x-vyva-qa-signature", send);
            qaForwarded = true;
          }
        } else if (live) {
          if (liveKey) {
            const age = Date.now() - Number(call.data.timestamp) * 1000;
            if (!ticket || age < -5000 || age > privateCallMaximumAgeMs ||
                !await claimScheduledLiveCall(liveKey, ticket, call.data.id, "+" + call.data.from.replace(/^\+/, ""))) continue;
          }
          scheduled.push(call.data);
        }
      }
    }
  }
  if (!scheduled.length) return qaForwarded;
  await forwardScheduledEnvelope(scheduled, liveKey ?? secret, liveKey ? "x-vyva-live-webhook" : "x-hub-signature-256", send);
  return true;
}

async function forwardScheduledEnvelope(scheduled: z.infer<typeof offer>[], secret: string,
    header: "x-vyva-qa-signature" | "x-vyva-live-webhook" | "x-hub-signature-256", send: typeof globalThis.fetch) {
  const body = JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: accountId, changes: [
    { field: "calls", value: { metadata: { phone_number_id: phoneId }, calls: scheduled } },
  ] }] });
  const signature = createHmac("sha256", secret)
    .update(header === "x-vyva-live-webhook" ? "scheduled-live-webhook-v1:" + body : body).digest("hex");
  const response = await send("https://console.vyva.life/api/brain-coach/scheduled/calls", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(24_000),
    headers: { "content-type": "application/json", [header]: `sha256=${signature}` }, body,
  });
  if (response.status !== 204) throw new Error("Scheduled call webhook did not confirm delivery");
}

export function getPrivateCallingChallenge(req: Request, res: Response) {
  const token = process.env.META_VYVA_HEALTH_VERIFY_TOKEN;
  const challenge = req.query["hub.challenge"];
  const submitted = req.query["hub.verify_token"];
  if (!token || req.query["hub.mode"] !== "subscribe" || typeof submitted !== "string"
    || !equal(submitted, token) || typeof challenge !== "string" || !/^\d{1,100}$/.test(challenge)) return res.sendStatus(403);
  return res.type("text/plain").send(challenge);
}

async function metaAction(token: string, callId: string, action: string, answer?: string) {
  const response = await fetch(`https://graph.facebook.com/v27.0/${phoneId}/calls`, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(4500),
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", call_id: callId, action,
      ...(answer ? { session: { sdp_type: "answer", sdp: answer } } : {}) }),
  });
  // `response.json()` is `unknown`, so `.success` needs a shape. Left as
  // `unknown` at the leaf and compared with a strict `!== true`, so anything
  // other than a literal true still throws — same reasoning as the diagnostic
  // route: an external API's shape is a claim, not a promise.
  const body = (await response.json()) as { success?: unknown } | null;
  if (!response.ok || body?.success !== true) throw new Error("Meta call action failed");
}

export async function postPrivateCallingEvent(req: Request, res: Response) {
  const metaSecret = process.env.META_VYVA_HEALTH_APP_SECRET;
  const signature = req.get("x-hub-signature-256");
  if (!metaSecret || !Buffer.isBuffer(req.body) || !signature || !equal(signature,
    `sha256=${createHmac("sha256", metaSecret).update(req.body).digest("hex")}`)) return res.sendStatus(401);
  let payload: unknown;
  try { payload = JSON.parse(req.body.toString("utf8")); } catch { return res.sendStatus(400); }
  try {
    if (await forwardScheduledCallingOffers(payload, metaSecret) &&
        !privateInboundOffers(payload, process.env.VYVA_PRIVATE_CALL_TESTER ?? "").size) return res.sendStatus(204);
  } catch { return res.sendStatus(503); }
  return forwardPrivateCallingEvent(payload, res);
}

export async function requestPrivateStudio(data: { offer: string } | { probe: true }) {
  const studioUrl = process.env.VYVA_PRIVATE_CALL_STUDIO_URL;
  const relaySecret = process.env.VYVA_BRAIN_COACH_CALL_RELAY_SECRET;
  const share = process.env.VYVA_STUDIO_PRIVATE_DEPLOYMENT_SHARE;
  if (!studioUrl || !relaySecret || !share) throw new Error("Studio call configuration unavailable");
  const url = new URL(studioUrl);
  if (url.protocol !== "https:" || !url.hostname.endsWith(".vercel.app") || url.username || url.password) {
    throw new Error("Invalid Studio preview deployment");
  }
  const access = new URL("/", url);
  access.searchParams.set("_vercel_share", share);
  const grant = await fetch(access, { redirect: "manual", signal: AbortSignal.timeout(3500) });
  const cookies = grant.headers.getSetCookie().map(value => value.split(";", 1)[0]).join("; ");
  if (grant.status !== 307 || !cookies) throw new Error("Studio deployment access unavailable");
  const body = JSON.stringify(data);
  const signature = createHmac("sha256", relaySecret).update(body).digest("hex");
  const response = await fetch(url, { method: "POST", body, redirect: "error", signal: AbortSignal.timeout(14_000),
    headers: { "content-type": "application/json", "x-vyva-call-signature": `sha256=${signature}`, cookie: cookies },
  });
  if (!response.ok) throw new Error("Studio call negotiation failed");
  return response.json();
}

export async function forwardPrivateCallingEvent(payload: unknown, res: Response) {
  if (process.env.VYVA_PRIVATE_CALL_ENABLED !== "1") return res.sendStatus(503);
  const matching = privateInboundOffers(payload, process.env.VYVA_PRIVATE_CALL_TESTER ?? "");
  if (!matching.size) return res.sendStatus(204);
  if (matching.size !== 1) return res.sendStatus(400);
  const call = [...matching.values()][0];
  const token = process.env.META_VYVA_HEALTH_ACCESS_TOKEN;
  if (!token) return res.sendStatus(503);

  try {
    await db.transaction(async tx => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`${purpose}:${call.id}`}))`);
      const [existing] = await tx.select({ id: communicationsLog.id }).from(communicationsLog)
        .where(and(inArray(communicationsLog.purpose, [purpose, qaCallPurpose]), eq(communicationsLog.provider_message_id, call.id))).limit(1);
      if (existing) return;
      const recipient = `+${call.from.replace(/^\+/, "")}`;
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`${qaCallPurpose}:${recipient}`}))`);
      const callStartedAt = Number(call.timestamp) * 1000;
      const [invite] = await tx.select({ id: communicationsLog.id, sentAt: communicationsLog.sent_at,
        metadata: communicationsLog.metadata }).from(communicationsLog)
        .where(and(eq(communicationsLog.purpose, qaInvitePurpose), eq(communicationsLog.recipient, recipient),
          eq(communicationsLog.status, "accepted"), lte(communicationsLog.sent_at, new Date(callStartedAt + 1000))))
        .orderBy(desc(communicationsLog.sent_at)).limit(1);
      const sentAt = invite?.sentAt ? +new Date(invite.sentAt) : 0;
      const qaWindow = qaInviteForCall(sentAt, callStartedAt);
      if (qaWindow === "expired") return;
      const isQa = qaWindow === "valid";
      const practiceEnabled = isQa && (invite?.metadata as { qaPractice?: boolean } | null)?.qaPractice === true;
      if (isQa) {
        const [used] = await tx.select({ id: communicationsLog.id }).from(communicationsLog)
          .where(and(eq(communicationsLog.purpose, qaCallPurpose), eq(communicationsLog.recipient, recipient),
            practiceEnabled ? sql`${communicationsLog.metadata}->>'inviteId'=${invite.id}`
              : sql`coalesce(${communicationsLog.metadata}->>'practiceEnabled','false')!='true'`)).limit(1);
        if (used) return;
      }

      let accepted = false;
      let metadata: { inviteId?: string; practiceEnabled?: boolean; language?: "en"; studioVersion?: number; sessionId?: string } =
        isQa ? { inviteId: invite.id, practiceEnabled, language: "en" } : {};
      try {
        const studio = isQa ? await openQaStudio(call.session.sdp) : null;
        if (studio) metadata = { ...metadata, studioVersion: studio.studioVersion, sessionId: studio.sessionId };
        const { answer } = studio ?? studioAnswer.parse(await requestPrivateStudio({ offer: call.session.sdp }));
        await metaAction(token, call.id, "pre_accept", answer);
        await metaAction(token, call.id, "accept", answer);
        accepted = true;
      } catch (error) {
        if (!isQa) throw error;
      } finally {
        if (!accepted) await metaAction(token, call.id, "terminate").catch(() => undefined);
        await tx.insert(communicationsLog).values({ purpose: isQa ? qaCallPurpose : purpose, provider_message_id: call.id,
          channel: "whatsapp_call", recipient: isQa ? recipient : "private_test", status: accepted ? "accepted" : "failed", metadata });
      }
    });
    return res.sendStatus(204);
  } catch {
    return res.sendStatus(503);
  }
}
