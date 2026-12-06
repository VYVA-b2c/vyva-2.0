import crypto from "node:crypto";

// Dedicated website messaging identity. Never fall back to another number's token.
export const WHATSAPP_SENDER = { phone: "+34856634176", phoneNumberId: "1415540394986232", accountId: "1154439700568227", name: "VYVA health" };
export function whatsappToken() { return process.env.META_VYVA_HEALTH_ACCESS_TOKEN?.trim() || ""; }
export function whatsappManualSendingEnabled() { return process.env.META_VYVA_HEALTH_SEND_ENABLED === "true"; }
export function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
export function normalizePhone(value: unknown) {
  const phone = typeof value === "string" ? value.replace(/[\s().-]/g, "") : "";
  return /^\+[1-9]\d{7,14}$/.test(phone) ? phone : null;
}
export function normalizedCopy(value: string) { return value.replace(/\\n/g, "\n").replace(/\s+/g, " ").trim(); }
export function renderWelcome(body: string, name: string) {
  if (!name.trim() || /[{}\r\n]/.test(name) || !body.includes("{{1}}") || /{{(?!1}})/.test(body)) throw new Error("This template needs a valid first name and exactly one supported parameter.");
  return body.replaceAll("{{1}}", name.trim());
}
export function reviewHash(value: unknown) { return crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex"); }
export async function metaWhatsappGet(path: string) {
  if (!whatsappToken()) throw new Error("VYVA health API access is not connected. Add its dedicated token as META_VYVA_HEALTH_ACCESS_TOKEN.");
  const response = await fetch(`https://graph.facebook.com/v27.0/${path}`, { headers: { Authorization: `Bearer ${whatsappToken()}` }, signal: AbortSignal.timeout(12000) });
  const data = record(await response.json());
  if (!response.ok) throw new Error("Meta could not verify WhatsApp access. Check the token’s access to this business number and its templates.");
  return data;
}

// Read the existing conversation mirror only. This never invokes an agent or changes its setup.
export async function verifyWhatsappReplyWindow(metadata: Record<string, unknown>, recipient: string, now = Date.now()) {
  const { conversationId, transcriptIndex, inboundReplyKey } = metadata;
  if (typeof conversationId !== "string" || !/^conv_[a-zA-Z0-9_-]+$/.test(conversationId) || !Number.isInteger(transcriptIndex) || Number(transcriptIndex) < 0 || inboundReplyKey !== `${conversationId}:${transcriptIndex}`) throw new Error("This reply has no verifiable incoming-message reference.");
  const key = process.env.ELEVENLABS_API_KEY?.trim();
  if (!key) throw new Error("The incoming WhatsApp message cannot be verified right now.");
  const response = await fetch(`https://api.elevenlabs.io/v1/convai/conversations/${encodeURIComponent(conversationId)}`, { headers: { "xi-api-key": key }, signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw new Error("The incoming WhatsApp message could not be verified. No message was sent.");
  const conversation = record(await response.json());
  const details = record(conversation.metadata);
  const whatsapp = record(details.whatsapp);
  const caller = whatsapp.whatsapp_user_id || record(whatsapp.recipient).phone;
  const callerPhone = typeof caller === "string" && /^\+?\d{8,15}$/.test(caller) ? normalizePhone(`+${caller.replace(/^\+/, "")}`) : null;
  if (conversation.conversation_id !== conversationId || details.conversation_initiation_source !== "whatsapp" || details.text_only !== true || whatsapp.direction !== "inbound" || whatsapp.whatsapp_phone_number_id !== WHATSAPP_SENDER.phoneNumberId || callerPhone !== recipient) throw new Error("The incoming message does not match this recipient and VYVA WhatsApp number.");
  const turn = record(Array.isArray(conversation.transcript) ? conversation.transcript[Number(transcriptIndex)] : null);
  if (Array.isArray(conversation.transcript) && conversation.transcript.slice(Number(transcriptIndex) + 1).some(item => record(item).role === "user")) throw new Error("A newer reply is available. Review its draft before responding.");
  if (turn.role !== "user" || typeof turn.message !== "string" || !turn.message.trim() || turn.message !== metadata.originalInboundText || typeof details.start_time_unix_secs !== "number" || typeof turn.time_in_call_secs !== "number" || turn.time_in_call_secs < 0) throw new Error("The incoming-message content or timestamp cannot be verified.");
  const received = (details.start_time_unix_secs + turn.time_in_call_secs) * 1000;
  const recorded = typeof metadata.receivedAt === "string" ? Date.parse(metadata.receivedAt) : NaN;
  const expires = received + 24 * 60 * 60 * 1000;
  // Keep a minute's margin so a window cannot expire during the final provider request.
  if (!Number.isFinite(received) || !Number.isFinite(recorded) || Math.abs(received - recorded) > 1000 || received > now || expires <= now + 60000) throw new Error("The verified WhatsApp reply window has closed or is too close to expiry. An approved Meta template is required.");
  return new Date(expires).toISOString();
}
