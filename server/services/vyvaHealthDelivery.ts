import { and, eq, gt, inArray, sql } from "drizzle-orm";
import { db } from "../db.js";
import { communicationsLog } from "../../shared/schema.js";
import { HEALTH_PHONE_ID, record, type HealthDelivery } from "../lib/vyvaHealthInbound.js";
import { qaInvitePurpose } from "../routes/vyvaHealthWhatsAppQa.js";

// Signed delivery receipts only update an existing send for this dedicated number.
// They never send, retry, create drafts, or change any other connection.
export async function saveHealthDelivery(receipt: HealthDelivery) {
  return db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'health_delivery:'+receipt.id}))`);
    const [row] = await tx.select().from(communicationsLog).where(and(
      eq(communicationsLog.channel,"whatsapp"), eq(communicationsLog.provider_message_id,receipt.id),
      eq(communicationsLog.recipient,receipt.recipient),
      inArray(communicationsLog.purpose,["marketing_manual_meta_whatsapp","marketing_manual_meta_whatsapp_self_test","private_studio_brain_coach_invite",qaInvitePurpose]),
      sql`${communicationsLog.metadata}->>'senderPhoneNumberId'=${HEALTH_PHONE_ID}`,
    )).limit(1).for("update");
    if (!row) {
      if (process.env.VYVA_PRIVATE_CALL_TESTER && receipt.recipient === `+${process.env.VYVA_PRIVATE_CALL_TESTER}`) {
        const [pending] = await tx.select({ id: communicationsLog.id }).from(communicationsLog).where(and(
          eq(communicationsLog.purpose, qaInvitePurpose), eq(communicationsLog.recipient, receipt.recipient),
          eq(communicationsLog.status, "pending"), gt(communicationsLog.created_at, new Date(Date.now() - 60_000)),
        )).limit(1);
        if (pending) throw new Error("Wait for the QA invite submission to be saved");
      }
      return false;
    }
    const metadata = record(row.metadata);
    const isQa = row.purpose === qaInvitePurpose;
    const current = isQa ? String(metadata.deliveryStatus ?? "accepted") : row.status;
    const rank: Record<string,number> = {accepted:0,sent:1,failed:2,delivered:3,read:4};
    if ((rank[receipt.status] ?? -1) < (rank[current] ?? 0)) return false;
    if (current === receipt.status && String(metadata.deliveryStatusAt || "") >= receipt.at) return false;
    await tx.update(communicationsLog).set({...(isQa ? {} : {status:receipt.status}),
      metadata:{...metadata,deliveryStatus:receipt.status,deliveryStatusAt:receipt.at,
        deliveryErrors:receipt.status === "failed" ? receipt.errors : [],webhookSignatureVerified:true},
    }).where(eq(communicationsLog.id,row.id));
    return true;
  });
}
