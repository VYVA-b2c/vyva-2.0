import crypto from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { db } from "../db.js";
import { communicationsLog } from "../../shared/schema.js";
import { metaWhatsappGet, record, normalizePhone, WHATSAPP_SENDER, whatsappToken } from "./marketingWhatsapp.js";

export const SELF_TEST_RECIPIENT = "+34664338991";
export const SELF_TEST_PURPOSE = "marketing_manual_meta_whatsapp_self_test";
// A 256-bit capability issued out of band authorises exactly one logged test to
// Karim. It cannot change the recipient, message, sender or general sending flag.
export async function sendHealthSelfTest(id:string, key:string) {
  if (!/^[a-f0-9-]{36}$/.test(id) || !/^[a-f0-9]{64}$/.test(key)) throw Error("Invalid test authorisation.");
  if (!whatsappToken()) throw Error("VYVA health token is not connected.");
  const hash=crypto.createHash("sha256").update(key).digest("hex");
  const claimed=await db.transaction(async tx=>{
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`health-self-test:${id}`}))`);
    const [row]=await tx.select().from(communicationsLog).where(eq(communicationsLog.id,id)).for("update");
    const meta=record(row?.metadata); const created=row?.created_at ? new Date(row.created_at).getTime() : NaN;
    if (!row || row.purpose!==SELF_TEST_PURPOSE || row.recipient!==SELF_TEST_RECIPIENT || row.channel!=="whatsapp" || row.status!=="self_test_authorised" || meta.senderPhoneNumberId!==WHATSAPP_SENDER.phoneNumberId || !["web_visit_first_welcome_b2c_fr","web_visit_module_information_b2c_fr","web_visit_module_memory_attention_b2c_fr"].includes(String(meta.templateName)) || typeof meta.selfTestKeyHash!=="string" || meta.selfTestKeyHash.length!==64 || !crypto.timingSafeEqual(Buffer.from(hash),Buffer.from(meta.selfTestKeyHash)) || !Number.isFinite(created) || created>Date.now() || Date.now()-created>30*60*1000) throw Error("Test authorisation is invalid, expired or already used.");
    await tx.update(communicationsLog).set({status:"self_test_pending"}).where(eq(communicationsLog.id,id));
    return row;
  });
  try {
    const sender=await metaWhatsappGet(`${WHATSAPP_SENDER.phoneNumberId}?fields=id,display_phone_number,verified_name`);
    if (normalizePhone(sender.display_phone_number)!==WHATSAPP_SENDER.phone) throw Error("Sender verification failed.");
    const response=await fetch(`https://graph.facebook.com/v27.0/${WHATSAPP_SENDER.phoneNumberId}/messages`,{
      method:"POST", headers:{Authorization:`Bearer ${whatsappToken()}`,"Content-Type":"application/json"},
      body:JSON.stringify({messaging_product:"whatsapp",to:SELF_TEST_RECIPIENT.slice(1),type:"template",template:{name:String(record(claimed.metadata).templateName),language:{code:"fr"},components:[{type:"body",parameters:[{type:"text",text:"Karim"}]}]}}),signal:AbortSignal.timeout(15000),
    });
    const data=record(await response.json()); const messageId=record(Array.isArray(data.messages)?data.messages[0]:null).id;
    if (!response.ok) {
      const error=record(data.error); const detail=String(record(error.error_data).details || error.message || "Meta rejected the test").replaceAll(whatsappToken(),"[redacted]").slice(0,1000);
      await db.update(communicationsLog).set({status:"self_test_rejected",metadata:{...record(claimed.metadata),providerFailure:{code:error.code,details:detail}}}).where(eq(communicationsLog.id,id));
      return {accepted:false,code:error.code,details:detail};
    }
    if(typeof messageId!=="string") throw Error("Meta did not confirm acceptance; do not retry.");
    await db.update(communicationsLog).set({status:"accepted",provider_message_id:messageId}).where(eq(communicationsLog.id,id));
    return {accepted:true,messageId,recipient:SELF_TEST_RECIPIENT,sender:WHATSAPP_SENDER.phone};
  } catch(error) {
    await db.update(communicationsLog).set({status:"self_test_unknown"}).where(eq(communicationsLog.id,id));
    throw error;
  }
}
