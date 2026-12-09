import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { communicationsLog } from "../../shared/schema.js";
import { db } from "../db.js";
import { chooseHealthFollowup, HEALTH_PHONE_ID, healthInboundMessages, record, type HealthInbound } from "../lib/vyvaHealthInbound.js";
import { requestPrivateStudio } from "../routes/vyvaHealthPrivateCalling.js";
import { assertHealthContactNotOptedOut } from "./vyvaHealthInbound.js";

const pilotPurpose = "private_studio_brain_coach_text_reply";
const healthAccount = "1154439700568227";
const replyText = z.string().trim().min(1).max(2000);
const studioOutput = z.union([
  z.object({ reply: replyText, studioEnvironment: z.literal("production"), studioVersion: z.number().int().positive() }),
  z.object({ reply: replyText, studioEnvironment: z.undefined() }),
]);
const graphOutput = z.object({ messages: z.array(z.object({ id: z.string().startsWith("wamid.") })).length(1) });

export function privateStudioTextMessages(payload: unknown, tester: string, now = Date.now()) {
  const root = record(payload);
  if (!/^\d{7,15}$/.test(tester) || !Array.isArray(root.entry)) return [];
  const entry = root.entry.filter(item => record(item).id === healthAccount);
  return healthInboundMessages({ ...root, entry }).filter(message => {
    const age = now - Date.parse(message.receivedAt);
    return message.from === `+${tester}` && message.type === "text"
      && message.text.trim().length > 0 && message.text.length <= 2000
      && age >= -5000 && age <= 10 * 60_000
      && !chooseHealthFollowup(message.text).optOut;
  });
}

export async function sendPrivateStudioTextReply(message: HealthInbound) {
  const tester = process.env.VYVA_PRIVATE_CALL_TESTER;
  const token = process.env.META_VYVA_HEALTH_ACCESS_TOKEN;
  if (process.env.VYVA_PRIVATE_TEXT_ENABLED !== "1" || !tester || !token || message.from !== `+${tester}`) return;
  await assertHealthContactNotOptedOut(message.from);
  const matching = and(eq(communicationsLog.purpose, pilotPurpose), eq(communicationsLog.recipient, message.from),
    sql`${communicationsLog.metadata}->>'inboundMessageId'=${message.id}`);
  const [existing] = await db.select({ id: communicationsLog.id }).from(communicationsLog).where(matching).limit(1);
  if (existing) return;

  const studio = studioOutput.parse(await requestPrivateStudio({ text: message.text }));
  await assertHealthContactNotOptedOut(message.from);
  const metadata = { inboundMessageId: message.id, senderPhoneNumberId: HEALTH_PHONE_ID,
    ...(studio.studioEnvironment === "production" ? { studioEnvironment: studio.studioEnvironment, studioVersion: studio.studioVersion } : {}) };
  const reservation = await db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`${pilotPurpose}:${message.id}`}))`);
    const [prior] = await tx.select({ id: communicationsLog.id }).from(communicationsLog).where(matching).limit(1);
    if (prior) return undefined;
    const [row] = await tx.insert(communicationsLog).values({
      channel: "whatsapp", purpose: pilotPurpose, recipient: message.from, status: "pending", metadata,
    }).returning({ id: communicationsLog.id });
    return row;
  });
  if (!reservation) return;

  try {
    const response = await fetch(`https://graph.facebook.com/v27.0/${HEALTH_PHONE_ID}/messages`, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(6000),
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to: tester, type: "text",
        context: { message_id: message.id }, text: { preview_url: false, body: studio.reply } }),
    });
    const data = await response.json();
    const result = graphOutput.safeParse(data);
    if (!response.ok || !result.success) {
      const code = record(record(data).error).code;
      await db.update(communicationsLog).set({ status: response.ok ? "unknown" : "failed",
        metadata: { ...metadata, ...(Number.isInteger(code) ? { metaCode: code } : {}) },
      }).where(eq(communicationsLog.id, reservation.id));
      return;
    }
    await db.update(communicationsLog).set({ status: "accepted", sent_at: new Date(),
      provider_message_id: result.data.messages[0].id }).where(eq(communicationsLog.id, reservation.id));
  } catch {
    // A provider timeout may follow acceptance. Keep this reservation to prevent a duplicate reply.
    await db.update(communicationsLog).set({ status: "unknown" })
      .where(and(eq(communicationsLog.id, reservation.id), eq(communicationsLog.status, "pending")));
  }
}
