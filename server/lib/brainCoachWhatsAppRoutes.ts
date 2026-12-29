import { z } from "zod";

const metaId = z.string().regex(/^\d{5,30}$/);
const credentialName = z.string().regex(/^[A-Z][A-Z0-9_]{2,100}$/);
const routeKey = z.string().regex(/^[a-z0-9_]{1,60}$/);
const routeDefinition = z.object({ accountId: metaId, phoneId: metaId, tokenEnv: credentialName,
  appSecretEnv: credentialName, verifyTokenEnv: credentialName,
  voiceTemplate: z.string().regex(/^[a-z0-9_]{1,512}$/).optional() }).strict();
const marketMap = z.record(z.string().regex(/^[A-Z]{2}$/), routeKey);
export type WhatsAppSender = z.infer<typeof routeDefinition> & { id: string };
export const legacyHealthSender: WhatsAppSender = {
  id: "health227", accountId: "1154439700568227", phoneId: "1415540394986232",
  tokenEnv: "META_VYVA_HEALTH_ACCESS_TOKEN", appSecretEnv: "META_VYVA_HEALTH_APP_SECRET", verifyTokenEnv: "META_VYVA_HEALTH_VERIFY_TOKEN",
};

// Sender credentials stay on the relay. The country map is independent of
// the sender registry so retiring a market route cannot reroute an open call.
export function registeredSenders(env = process.env): WhatsAppSender[] {
  if (!env.BC_WHATSAPP_SENDERS) return [legacyHealthSender];
  try {
    const parsed = z.record(routeKey, routeDefinition).parse(JSON.parse(env.BC_WHATSAPP_SENDERS));
    const senders = [legacyHealthSender, ...Object.entries(parsed).map(([id, value]) => ({ id, ...value }))];
    if (new Set(senders.map(s => s.id)).size !== senders.length || new Set(senders.map(s => s.phoneId)).size !== senders.length) return [legacyHealthSender];
    return senders;
  } catch { return [legacyHealthSender]; }
}

export function marketSender(market: string | undefined, env = process.env, transitionalMarket?: string): WhatsAppSender | undefined {
  // Old signed console requests have no market. Retain their existing route
  // during rolling deployment, but never default a specified market.
  if (market === undefined) return legacyHealthSender;
  try {
    const routes = marketMap.parse(JSON.parse(env.BC_WHATSAPP_MARKETS ?? "{}"));
    const id = routes[market] ?? (transitionalMarket ? routes[transitionalMarket] : undefined);
    return registeredSenders(env).find(s => s.id === id);
  } catch { return undefined; }
}

export function senderForReceipt(metadata: unknown, env = process.env): WhatsAppSender | undefined {
  const row = metadata as { senderRoute?: string; senderAccountId?: string; senderPhoneNumberId?: string } | null;
  if (!row?.senderRoute && !row?.senderAccountId && !row?.senderPhoneNumberId) return legacyHealthSender;
  return registeredSenders(env).find(s => s.id === row?.senderRoute && s.accountId === row.senderAccountId && s.phoneId === row.senderPhoneNumberId);
}

export function senderForWebhook(accountId: string, phoneId: string, appSecret: string, env = process.env): WhatsAppSender | undefined {
  return registeredSenders(env).find(s => s.accountId === accountId && s.phoneId === phoneId && env[s.appSecretEnv] === appSecret);
}

export function senderMetadata(sender: WhatsAppSender) {
  return { senderRoute: sender.id, senderAccountId: sender.accountId, senderPhoneNumberId: sender.phoneId };
}
