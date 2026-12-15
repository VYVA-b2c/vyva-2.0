import { createHmac } from "node:crypto";
import { z } from "zod";

export const qaInvitePurpose = "private_studio_brain_coach_qa_invite";
export const qaCallPurpose = "private_studio_brain_coach_qa_call";
export const qaInviteLifetimeMs = 20 * 60 * 1000;
export const privateCallMaximumAgeMs = 45_000;

export function qaReplyWindowOpen(replyAt: number, now = Date.now()) {
  return replyAt <= now && now < replyAt + 24 * 60 * 60 * 1000;
}

export function qaInviteCanResend(invites: { status: string; sentAt: Date | null }[], hasCall: boolean, now = Date.now(), replyAt = NaN) {
  const [latest] = invites;
  if (!latest || hasCall || latest.status !== "accepted" || !latest.sentAt) return false;
  const sentAt = latest.sentAt.getTime();
  return now >= sentAt + qaInviteLifetimeMs + privateCallMaximumAgeMs
    && (invites.length === 1 || (invites.length === 2 && replyAt > sentAt && qaReplyWindowOpen(replyAt, now)));
}

export function qaPracticeInviteAvailable(invites: { status: string; sentAt: Date | null; metadata: unknown }[], replyAt: number,
  call: { status: string; metadata: unknown } | undefined, now = Date.now()) {
  const [last] = invites;
  const isPractice = (invite: typeof last) => (invite.metadata as { qaPractice?: boolean } | null)?.qaPractice === true;
  const practiceCount = invites.filter(isPractice).length;
  if (!qaReplyWindowOpen(replyAt, now) || last?.status !== "accepted" || !last.sentAt) return false;
  const sentAt = last.sentAt.getTime();
  if (now < sentAt + qaInviteLifetimeMs + privateCallMaximumAgeMs) return false;
  if (practiceCount === 0) return true;
  if (!isPractice(last)) return false;
  if (practiceCount === 1 && !call) return true;
  if (call?.status !== "accepted") return false;

  const practice = (call.metadata as { voicePractice?: { scores?: unknown } } | null)?.voicePractice;
  return (practiceCount <= 2 && practice == null) ||
    (replyAt > sentAt && (practice == null || (Array.isArray(practice.scores) && practice.scores.length < 2)));
}

export function qaPilotInviteAvailable(invite: { status: string; sentAt: Date | null } | undefined, replyAt: number,
  completed: boolean, alreadyInvited: boolean, now = Date.now()) {
  const sentAt = invite?.sentAt?.getTime();
  return invite?.status === "accepted" && sentAt !== undefined && completed && !alreadyInvited &&
    qaReplyWindowOpen(replyAt, now) && now >= sentAt + qaInviteLifetimeMs + privateCallMaximumAgeMs;
}

export function qaInviteForCall(sentAt: number, callStartedAt: number) {
  // Meta reports the start time in whole seconds.
  if (!sentAt || callStartedAt < sentAt - 1000) return "legacy";
  return callStartedAt < sentAt + qaInviteLifetimeMs ? "valid" : "expired";
}

const bridgeUrl = "https://5.222.107.190/private-call";
const release = z.object({
  studioEnvironment: z.literal("production"),
  studioVersion: z.number().int().positive(),
});

async function requestBridge(input: { probe: true } | { offer: string }) {
  const key = process.env.VYVA_PRIVATE_CALL_MEDIA_BRIDGE_SECRET;
  if (!key || process.env.VYVA_PRIVATE_CALL_MEDIA_BRIDGE_URL !== bridgeUrl) throw new Error("qa_media_bridge_unconfigured");
  const body = JSON.stringify(input);
  const signature = createHmac("sha256", key).update(body).digest("hex");
  const reply = await fetch(bridgeUrl, {
    method: "POST", body, redirect: "error", signal: AbortSignal.timeout(14_000),
    headers: { "content-type": "application/json", "x-vyva-call-signature": `sha256=${signature}` },
  }).catch(() => { throw new Error("qa_media_bridge_connection_failed"); });
  if (!reply.ok) throw new Error(`qa_media_bridge_http_${reply.status}`);
  return reply.json();
}

export async function probeQaStudio() {
  const result = release.extend({ ready: z.literal(true), voiceReady: z.literal(true), udpBridge: z.literal(true) })
    .safeParse(await requestBridge({ probe: true }));
  if (!result.success) throw new Error("qa_studio_voice_not_ready");
  return result.data;
}

export async function openQaStudio(offer: string) {
  return release.extend({ answer: z.string().startsWith("v=0").max(30_000), sessionId: z.uuid() })
    .parse(await requestBridge({ offer }));
}
