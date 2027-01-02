import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { journeyOutcomes } from "../../../shared/extraordinaryJourneys/settings.js";

export const providerId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
export const providerToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const hash = (value: string) => createHash("sha256").update(value).digest("hex");

export function secretMatches(expected: string, value: string) {
  return timingSafeEqual(Buffer.from(hash(expected), "hex"), Buffer.from(hash(value), "hex"));
}

export function journeyProviderConfig(env: NodeJS.ProcessEnv = process.env) {
  const agentId = env.ELEVENLABS_B2C_JOURNEYS_AGENT_ID?.trim();
  const branchId = env.ELEVENLABS_B2C_JOURNEYS_BRANCH_ID?.trim();
  const apiKey = env.ELEVENLABS_API_KEY?.trim();
  const toolSecret = env.VYVA_B2C_JOURNEYS_TOOL_SECRET?.trim();
  const webhookSecret = env.ELEVENLABS_B2C_JOURNEYS_WEBHOOK_SECRET?.trim();
  if (!agentId || !branchId || !apiKey || !toolSecret || !webhookSecret ||
    !/^agent_[A-Za-z0-9]+$/.test(agentId) || !/^agtbrch_[A-Za-z0-9]+$/.test(branchId)) return null;
  return { agentId, branchId, apiKey, toolSecret, webhookSecret };
}

type ProviderConfig = NonNullable<ReturnType<typeof journeyProviderConfig>>;

export async function signedJourneySession(config: ProviderConfig, send: typeof fetch = fetch) {
  const url = new URL("https://api.elevenlabs.io/v1/convai/conversation/get-signed-url");
  url.search = new URLSearchParams({
    agent_id: config.agentId, branch_id: config.branchId, include_conversation_id: "true",
  }).toString();
  try {
    const reply = await send(url, {
      headers: { "xi-api-key": config.apiKey, "Cache-Control": "no-store" }, redirect: "manual",
      signal: AbortSignal.timeout(6000),
    });
    if (!reply.ok) return null;
    const body = z.object({
      signed_url: z.string(),
      conversation_id: providerId.nullish(),
    }).safeParse(await reply.json());
    if (!body.success) return null;
    const signed = new URL(body.data.signed_url);
    if (signed.origin !== "wss://api.elevenlabs.io" || signed.pathname !== "/v1/convai/conversation" ||
      signed.username || signed.password || signed.hash || signed.searchParams.get("branch_id") !== config.branchId ||
      signed.searchParams.get("agent_id") !== config.agentId) return null;
    const urlId = signed.searchParams.get("conversation_id");
    const id = providerId.safeParse(body.data.conversation_id ?? urlId);
    if (!id.success || (urlId && urlId !== id.data)) return null;
    return { signedUrl: signed.href, conversationId: id.data };
  } catch {
    return null;
  }
}

function containsCallMedia(payload: unknown) {
  const pending = [payload];
  while (pending.length) {
    const current = pending.pop();
    if (!current || typeof current !== "object") continue;
    for (const [key, value] of Object.entries(current)) {
      if (/^(?:transcript|messages|audio|audio_url|audio_base64|full_audio|recording|recording_url)$/i.test(key)) {
        if (Array.isArray(value) ? value.length > 0 : value != null && value !== "") return true;
      } else if (value && typeof value === "object") pending.push(value);
    }
  }
  return false;
}

export function readJourneyCallback(raw: Buffer, header: string, config: ProviderConfig, now = Date.now()) {
  const fields = header.split(",").map((field) => field.trim());
  const timestamp = fields.filter((field) => /^t=\d{1,12}$/.test(field));
  const supplied = fields.filter((field) => /^v0=[a-f0-9]{64}$/i.test(field));
  if (timestamp.length !== 1 || supplied.length !== 1) return { status: 401 } as const;
  const seconds = Number(timestamp[0].slice(2));
  if (Math.abs(now / 1000 - seconds) > 300) return { status: 401 } as const;
  const expected = createHmac("sha256", config.webhookSecret).update(`${seconds}.`).update(raw).digest();
  if (!timingSafeEqual(expected, Buffer.from(supplied[0].slice(3), "hex"))) return { status: 401 } as const;

  let payload;
  try {
    payload = JSON.parse(raw.toString("utf8"));
  } catch {
    return { status: 400 } as const;
  }
  const failed = payload?.type === "call_initiation_failure";
  if (!failed && payload?.type !== "post_call_transcription") return { status: 204 } as const;
  const data = payload.data;
  if (!data || data.agent_id !== config.agentId) return { status: 204 } as const;
  const branches = [data.branch_id, data.agent_branch_id, data.metadata?.branch_id, data.metadata?.agent_branch_id]
    .filter((branch) => branch != null);
  if (!branches.length || branches.some((branch) => branch !== config.branchId)) return { status: 204 } as const;
  if (containsCallMedia(payload) || !providerId.safeParse(data.conversation_id).success) return { status: 400 } as const;
  const duration = failed ? 0 : data.metadata?.call_duration_secs;
  if (!Number.isFinite(duration) || duration < 0 || duration > 86400) return { status: 400 } as const;
  const journeyStatus = data.analysis?.data_collection_results?.journey_status;
  const outcome = z.enum(journeyOutcomes).safeParse(journeyStatus?.value ?? journeyStatus);
  return {
    status: 200,
    conversationId: data.conversation_id as string,
    outcome: failed ? "not_started" : outcome.success ? outcome.data : duration ? "paused" : "unknown",
    duration: Math.ceil(duration),
  } as const;
}
