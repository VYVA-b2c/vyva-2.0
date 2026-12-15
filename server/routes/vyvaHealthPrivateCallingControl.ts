import { createHash, timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "../db.js";
import { communicationsLog } from "../../shared/schema.js";
import { assertHealthContactNotOptedOut, latestVerifiedHealthReplyAt } from "../services/vyvaHealthInbound.js";
import { record } from "../lib/vyvaHealthInbound.js";
import { requestPrivateStudio } from "./vyvaHealthPrivateCalling.js";
import { postScheduledQa } from "./vyvaHealthScheduledQa.js";
import { probeQaStudio, qaCallPurpose, qaInviteCanResend, qaInviteLifetimeMs, qaInvitePurpose, qaPilotInviteAvailable, qaPracticeInviteAvailable, qaReplyWindowOpen } from "./vyvaHealthWhatsAppQa.js";

const graph = "https://graph.facebook.com/v27.0/1415540394986232";
const hash = (value: string) => createHash("sha256").update(value).digest();

type MetaResponseBody = {
  error?: { code?: unknown };
  calling?: { status?: unknown; call_icon_visibility?: unknown };
  success?: unknown;
  messages?: Array<{ id?: unknown }>;
} | null;

function practiceResult(metadata: unknown) {
  const scores = record(record(metadata).voicePractice).scores;
  if (!Array.isArray(scores) || !scores.length || scores.length > 2 || !scores.every(value => value === 0 || value === 1 || value === null)) return null;
  return { correct: scores.filter(value => value === 1).length, answered: scores.filter(value => value !== null).length,
    skipped: scores.filter(value => value === null).length, completed: scores.length === 2 };
}

export async function postPrivateCallingControl(req: Request, res: Response) {
  res.setHeader("Cache-Control", "no-store");
  const action = req.params.action;
  if (action === "scheduled-qa") return postScheduledQa(req, res);
  const qa = action === "qa-invite" || action === "qa-status" || action === "qa-check";
  const practice = action === "qa-invite" && req.body?.practice === true;
  const pilot = practice && req.body?.pilot === true;
  const requestedAssignment = req.body?.assignmentId;
  const assignmentId = typeof requestedAssignment === "string" && /^cpa_[a-z0-9]{12,64}$/.test(requestedAssignment) ? requestedAssignment : null;
  const practiceConfigured = (process.env.VYVA_WHATSAPP_PRACTICE_TOKEN?.length ?? 0) >= 48;
  const access = qa ? process.env.VYVA_PRIVATE_CALL_QA_TOKEN : process.env.VYVA_PRIVATE_CALL_OPERATOR_KEY;
  if (!access || !timingSafeEqual(hash(req.get("authorization") ?? ""), hash(`Bearer ${access}`))) {
    return res.sendStatus(401);
  }
  const token = process.env.META_VYVA_HEALTH_ACCESS_TOKEN;
  const tester = process.env.VYVA_PRIVATE_CALL_TESTER;
  if (process.env.VYVA_PRIVATE_CALL_ENABLED !== "1" || !token || !tester || !/^\d{7,15}$/.test(tester)) {
    return res.sendStatus(503);
  }
  if (!qa && action !== "check" && action !== "enable" && action !== "invite") return res.sendStatus(404);
  const purpose = qa ? qaInvitePurpose : "private_studio_brain_coach_invite";
  const recipient = `+${tester}`;
  if (action === "qa-invite" && req.body?.destination !== recipient) {
    return res.status(403).json({ reason: "destination_not_approved" });
  }
  if (pilot && !assignmentId) return res.sendStatus(400);

  const pilotScope = and(eq(communicationsLog.purpose, purpose), eq(communicationsLog.recipient, recipient),
    sql`${communicationsLog.metadata}->>'pilotAssignmentId'=${assignmentId}`);

  async function meta(path: "settings" | "messages", body?: unknown) {
    const response = await fetch(`${graph}/${path}`, { method: body ? "POST" : "GET",
      redirect: "error", signal: AbortSignal.timeout(8500),
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { ok: response.ok, data: (await response.json()) as MetaResponseBody };
  }

  try {
    if (action === "qa-status") {
      const invites = await db.select({ id: communicationsLog.id, status: communicationsLog.status, sentAt: communicationsLog.sent_at,
        createdAt: communicationsLog.created_at, metadata: communicationsLog.metadata }).from(communicationsLog)
        .where(and(eq(communicationsLog.purpose, purpose), eq(communicationsLog.recipient, recipient)))
        .orderBy(desc(communicationsLog.created_at)).limit(8);
      const [invite, previous] = invites;
      if (!invite) return res.json({ available: true, receipt: null });
      const practiceInvite = record(invite.metadata).qaPractice === true;
      const [call] = await db.select({ status: communicationsLog.status, at: communicationsLog.created_at,
        metadata: communicationsLog.metadata }).from(communicationsLog)
        .where(and(eq(communicationsLog.purpose, qaCallPurpose), eq(communicationsLog.recipient, recipient),
          practiceInvite ? sql`${communicationsLog.metadata}->>'inviteId'=${invite.id}`
            : sql`coalesce(${communicationsLog.metadata}->>'practiceEnabled','false')!='true'`)).limit(1);
      const expired = invite.sentAt && Date.now() >= +new Date(invite.sentAt) + qaInviteLifetimeMs;
      const metadata = call?.metadata as { studioVersion?: number } | undefined;
      const delivery = record(invite.metadata).deliveryStatus;
      const deliveryStatus = delivery === "sent" || delivery === "delivered" || delivery === "read" || delivery === "failed" ? delivery : null;
      const status = call ? (call.status === "accepted" ? "call_accepted" : "call_failed")
        : invite.status === "failed" || deliveryStatus === "failed" ? "rejected"
        : invite.status === "accepted" ? (expired ? "expired" : "sent") : "pending";
      const replyAt = await latestVerifiedHealthReplyAt(recipient);
      const recentPractice = assignmentId ? invites.filter(row => record(row.metadata).qaPractice === true) : [];
      const [historyCalls, priorPilot] = await Promise.all([
        recentPractice.length ? db.select({ status: communicationsLog.status, at: communicationsLog.created_at, metadata: communicationsLog.metadata })
          .from(communicationsLog).where(and(eq(communicationsLog.purpose, qaCallPurpose), eq(communicationsLog.recipient, recipient),
            inArray(sql<string>`${communicationsLog.metadata}->>'inviteId'`, recentPractice.map(row => row.id)))) : [],
        assignmentId ? db.select({ id: communicationsLog.id }).from(communicationsLog).where(pilotScope).limit(1) : [],
      ]);
      const callsByInvite = new Map(historyCalls.map(row => [record(row.metadata).inviteId, row] as const));
      const history = recentPractice.flatMap(row => {
        const taggedAssignment = record(row.metadata).pilotAssignmentId;
        if (taggedAssignment && taggedAssignment !== assignmentId) return [];
        const attempt = callsByInvite.get(row.id);
        const result = practiceResult(attempt?.metadata);
        const outcome = result?.completed ? result.answered === 0 ? "skipped" : "completed"
          : attempt?.status === "accepted" && Date.now() - attempt.at.getTime() < 180_000 ? "in_progress"
          : attempt || row.status === "failed" ? "retry"
          : row.sentAt && Date.now() >= row.sentAt.getTime() + qaInviteLifetimeMs ? "expired" : "awaiting_call";
        return [{ id: row.id, at: attempt?.at ?? row.sentAt ?? row.createdAt, outcome, practiceResult: result, pilot: taggedAssignment === assignmentId }];
      });
      const result = practiceResult(call?.metadata);
      return res.json({ available: true, receipt: { status, at: call?.at ?? invite.sentAt ?? invite.createdAt,
        language: "en", studioVersion: metadata?.studioVersion ?? null, deliveryStatus,
        deliveryAt: record(invite.metadata).deliveryStatusAt ?? null, practiceResult: result },
        canResend: !practiceInvite && qaReplyWindowOpen(replyAt) && qaInviteCanResend(invites.slice(0, 4), Boolean(call), Date.now(), replyAt),
        canPractice: practiceConfigured && qaPracticeInviteAvailable(invites.slice(0, 4), replyAt, practiceInvite ? call : undefined),
        canPilot: Boolean(assignmentId && practiceConfigured && qaPilotInviteAvailable(invite, replyAt, result?.completed === true, priorPilot.length > 0)),
        previousInviteAt: previous?.sentAt ?? null, history });
    }

    const studio = (qa ? await probeQaStudio() : await requestPrivateStudio({ probe: true })) as { ready?: unknown } | null;
    if (studio?.ready !== true) return res.status(503).json({ reason: "studio_unavailable" });

    if (action === "enable") {
      const current = await meta("settings");
      if (!current.ok) return res.status(502).json({ reason: "meta_settings_read_failed", code: current.data?.error?.code });
      if (current.data?.calling?.status !== "ENABLED" || current.data?.calling?.call_icon_visibility !== "DISABLE_ALL") {
        const updated = await meta("settings", { calling: { status: "ENABLED", call_icon_visibility: "DISABLE_ALL" } });
        if (!updated.ok || updated.data?.success !== true) {
          return res.status(502).json({ reason: "meta_settings_update_failed", code: updated.data?.error?.code });
        }
      }
    }

    const settings = await meta("settings");
    const publicButtonOff = settings.data?.calling?.call_icon_visibility === "DISABLE_ALL";
    const calling = settings.data?.calling?.status === "ENABLED";
    if (!settings.ok) return res.status(502).json({ reason: "meta_settings_read_failed", code: settings.data?.error?.code });
    if (action !== "invite" && action !== "qa-invite") return res.json({ studioReady: true, calling, publicButtonOff });
    if (!publicButtonOff || !calling) return res.status(409).json({ reason: "private_call_settings_required" });

    await assertHealthContactNotOptedOut(recipient);
    const replyAt = qa ? await latestVerifiedHealthReplyAt(recipient) : NaN;
    const reserved = await db.transaction(async tx => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${purpose}))`);
      if (qa) await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`${qaCallPurpose}:${recipient}`}))`);
      if (qa && !qaReplyWindowOpen(replyAt)) return { blocked: "whatsapp_window_closed" } as const;
      const invites = await tx.select({ id: communicationsLog.id, status: communicationsLog.status,
        sentAt: communicationsLog.sent_at, metadata: communicationsLog.metadata }).from(communicationsLog)
        .where(and(eq(communicationsLog.purpose, purpose), eq(communicationsLog.recipient, recipient)))
        .orderBy(desc(communicationsLog.created_at)).limit(4);
      const [prior] = invites;
      if (practice) {
        const [call] = prior && record(prior.metadata).qaPractice === true
          ? await tx.select({ status: communicationsLog.status, metadata: communicationsLog.metadata }).from(communicationsLog)
            .where(and(eq(communicationsLog.purpose, qaCallPurpose), eq(communicationsLog.recipient, recipient),
              sql`${communicationsLog.metadata}->>'inviteId'=${prior.id}`)).limit(1)
          : [];
        if (!practiceConfigured) return { blocked: "qa_resend_unavailable" } as const;
        if (pilot) {
          const [existingPilot] = await tx.select({ id: communicationsLog.id }).from(communicationsLog)
            .where(pilotScope).limit(1);
          if (!qaPilotInviteAvailable(prior, replyAt, practiceResult(call?.metadata)?.completed === true, Boolean(existingPilot)))
            return { blocked: "qa_resend_unavailable" } as const;
        } else if (!qaPracticeInviteAvailable(invites, replyAt, call)) return { blocked: "qa_resend_unavailable" } as const;
      } else if (qa && req.body?.resend === true) {
        const [call] = await tx.select({ id: communicationsLog.id }).from(communicationsLog)
          .where(and(eq(communicationsLog.purpose, qaCallPurpose), eq(communicationsLog.recipient, recipient))).limit(1);
        if (!qaInviteCanResend(invites, Boolean(call), Date.now(), replyAt)) return { blocked: "qa_resend_unavailable" } as const;
      } else if (prior) return { ...prior, existing: true };
      const [row] = await tx.insert(communicationsLog).values({
        purpose, recipient, channel: "whatsapp", status: "pending", metadata: practice ? { qaPractice: true, ...(pilot ? { pilotAssignmentId: assignmentId } : {}) } : {},
      }).returning({ id: communicationsLog.id, status: communicationsLog.status });
      return { ...row, existing: false };
    });
    if ("blocked" in reserved) return res.status(409).json({ reason: reserved.blocked });
    if (reserved.existing) return res.json({ submitted: reserved.status === "accepted", status: reserved.status });
    const send = await meta("messages", {
      messaging_product: "whatsapp", recipient_type: "individual", to: tester, type: "interactive",
      interactive: { type: "voice_call", body: { text: qa
        ? practice
          ? "VYVA Health private test. Tap Try Brain Coach to try two Brain Coach voice exercises in English."
          : "VYVA Health private test. Tap Try Brain Coach to speak with Studio Brain Coach in English."
        : "VYVA Health private test. Tap below to try Studio Brain Coach in Development." },
        action: { name: "voice_call", parameters: { display_text: "Try Brain Coach", ttl_minutes: 20 } } },
    });
    const messageId = send.data?.messages?.[0]?.id;
    if (send.ok && typeof messageId === "string" && messageId.startsWith("wamid.")) {
      await db.update(communicationsLog).set({ status: "accepted", provider_message_id: messageId,
        sent_at: new Date(), metadata: { senderPhoneNumberId: "1415540394986232", ...(practice ? { qaPractice: true } : {}),
          ...(pilot ? { pilotAssignmentId: assignmentId } : {}) } })
        .where(eq(communicationsLog.id, reserved.id));
      return res.json({ submitted: true });
    }
    const code = send.data?.error?.code;
    if (code === 131047) {
      await db.delete(communicationsLog).where(eq(communicationsLog.id, reserved.id));
      return res.status(409).json({ reason: "whatsapp_window_closed", code });
    }
    await db.update(communicationsLog).set({ status: "failed" }).where(eq(communicationsLog.id, reserved.id));
    return res.status(502).json({ reason: "meta_invite_rejected", code });
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    const qaFailure = qa && /^(?:qa_media_bridge_(?:unconfigured|connection_failed|http_\d{3})|qa_studio_voice_not_ready)$/.test(code);
    return res.status(503).json({ reason: qaFailure ? code : "private_call_control_unavailable" });
  }
}
