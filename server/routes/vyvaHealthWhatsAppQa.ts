import { createHmac } from "node:crypto";
import { z } from "zod";

export const qaInvitePurpose = "private_studio_brain_coach_qa_invite";
export const qaCallPurpose = "private_studio_brain_coach_qa_call";
export const qaInviteLifetimeMs = 20 * 60 * 1000;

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
  if (!key || process.env.VYVA_PRIVATE_CALL_MEDIA_BRIDGE_URL !== bridgeUrl) throw new Error("QA media bridge unavailable");
  const body = JSON.stringify(input);
  const signature = createHmac("sha256", key).update(body).digest("hex");
  const reply = await fetch(bridgeUrl, {
    method: "POST", body, redirect: "error", signal: AbortSignal.timeout(14_000),
    headers: { "content-type": "application/json", "x-vyva-call-signature": `sha256=${signature}` },
  });
  if (!reply.ok) throw new Error("QA media bridge unavailable");
  return reply.json();
}

export async function probeQaStudio() {
  return release.extend({ ready: z.literal(true), voice_key: z.literal(true), udpBridge: z.literal(true) })
    .parse(await requestBridge({ probe: true }));
}

export async function openQaStudio(offer: string) {
  return release.extend({ answer: z.string().startsWith("v=0").max(30_000), sessionId: z.uuid() })
    .parse(await requestBridge({ offer }));
}
