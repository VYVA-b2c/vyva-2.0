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

