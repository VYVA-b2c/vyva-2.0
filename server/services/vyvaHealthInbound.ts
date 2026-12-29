import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import crypto from "node:crypto";
import { db } from "../db.js";
import { communicationsLog, marketingContacts, marketingContentAssets } from "../../shared/schema.js";
import { chooseHealthFollowup, HEALTH_PHONE_ID, type HealthInbound, type HealthMenu } from "../lib/vyvaHealthInbound.js";
import { record } from "../lib/vyvaHealthInbound.js";

const WHATSAPP_SENDER = {
  phone: "+34856634176", phoneNumberId: HEALTH_PHONE_ID, accountId: "1154439700568227", name: "VYVA health",
};

function renderWelcome(body: string, name: string) {
  if (!name.trim() || /[{}\r\n]/.test(name) || !body.includes("{{1}}") || /{{(?!1}})/.test(body)) {
    throw new Error("This template needs a valid first name and exactly one supported parameter.");
  }
  return body.replaceAll("{{1}}", name.trim());
}

// Only this signed ingress creates these records. It never invokes a provider or queues delivery.
export async function saveHealthInbound(message: HealthInbound) {
  const key = `vyva_health_inbound:${message.id}`;
  return db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${key}))`);
    const [existing] = await tx.select({ id: marketingContentAssets.id }).from(marketingContentAssets).where(eq(marketingContentAssets.lovable_external_id, key)).limit(1);
    if (existing) return existing.id;
    const phone = message.from.slice(1);
    const contacts = await tx.select().from(marketingContacts).where(and(eq(marketingContacts.source, "website_leads"), or(sql`regexp_replace(coalesce(${marketingContacts.whatsapp_number},''),'[^0-9]','','g')=${phone}`, sql`regexp_replace(coalesce(${marketingContacts.phone_number},''),'[^0-9]','','g')=${phone}`))).limit(2);
    // The verified outbound record disambiguates repeated form submissions.
    // Never choose an arbitrary contact merely because two records share a phone.
    // Meta timestamps have whole-second precision; include that entire second.
    const [sent] = await tx.select().from(communicationsLog).where(and(eq(communicationsLog.recipient,message.from),inArray(communicationsLog.purpose,["marketing_manual_meta_whatsapp","marketing_manual_meta_whatsapp_self_test"]),sql`${communicationsLog.metadata}->>'senderPhoneNumberId'=${HEALTH_PHONE_ID}`,sql`${communicationsLog.created_at} < ${message.receivedAt}::timestamptz + interval '1 second'`,message.replyTo ? eq(communicationsLog.provider_message_id,message.replyTo) : inArray(communicationsLog.status,["accepted","sent","delivered","read"]))).orderBy(desc(communicationsLog.created_at)).limit(1);
    const sentContext = record(sent?.metadata);
    const [sentDraft] = typeof sentContext.draftId === "string" ? await tx.select().from(marketingContentAssets).where(eq(marketingContentAssets.id, sentContext.draftId)).limit(1) : [];
    const contextContactId = typeof sentContext.contactId === "string" ? sentContext.contactId : record(sentDraft?.metadata).contactId;
    const contact = typeof contextContactId === "string" ? contacts.find(item => item.id === contextContactId) || null : contacts.length === 1 ? contacts[0] : null;
    const [welcome] = contact ? await tx.select().from(marketingContentAssets).where(and(sql`${marketingContentAssets.metadata}->>'contactId'=${contact.id}`, sql`${marketingContentAssets.metadata}->>'draftKind'='website_first_welcome'`)).orderBy(desc(marketingContentAssets.created_at)).limit(1) : [];
    const welcomeMeta = record(welcome?.metadata);
    const audience = welcomeMeta.audience === "b2c" || welcomeMeta.audience === "b2b" ? welcomeMeta.audience : null;
    const priorTitle=String(record(sent?.metadata).templateName || "");
    const sentMeta=record(sent?.metadata);
    const menu=record(sentMeta.replyMenu);
    const context=menu.version===2 && typeof menu.kind==="string" && typeof menu.choices==="object" ? menu as HealthMenu : priorTitle.startsWith("web_visit_module_information_b2c_") ? "module_information" as const : priorTitle.startsWith("web_visit_first_welcome_") ? "welcome" as const : undefined;
    const sentLanguage=typeof sentMeta.templateLanguage==="string" ? sentMeta.templateLanguage.split(/[-_]/)[0] : null;
    const choice = chooseHealthFollowup(message.text, sentLanguage || welcome?.language || contact?.language,context);
    const reasons = [...choice.reasons];
    if (!contact) reasons.push(contacts.length > 1 ? "multiple_contacts_match_number" : "unknown_website_contact");
    if (audience !== "b2c") reasons.push(audience === "b2b" ? "b2b_followup_needs_review" : "audience_needs_review");
    if (welcomeMeta.audiencePath === "family") reasons.push("family_followup_needs_review");
    if (!message.text.trim()) reasons.push("non_text_message_needs_review");
    if (contact?.consent_status === "opted_out") reasons.push("contact_opted_out");
    if (Date.parse(message.receivedAt) > Date.now() + 60000) reasons.push("future_timestamp");
    const bases = !reasons.length && choice.templateTitle ? await tx.select().from(marketingContentAssets).where(and(eq(marketingContentAssets.title, choice.templateTitle),eq(marketingContentAssets.channel,"whatsapp"),eq(marketingContentAssets.language,choice.language))).limit(2) : [];
    const base = bases.length === 1 && ["web_visit_module_followup_b2c","web_visit_response_followup_b2c","web_visit_plan_selection_b2c"].includes(String(record(bases[0].design_json).templateGroup)) && ["draft","approved","review"].includes(bases[0].status) ? bases[0] : null;
    if (!reasons.length && !base) reasons.push("missing_or_duplicate_saved_template");
    if(base?.status==="review" || base?.body.includes("{{checkout_url}}")) reasons.push("saved_template_requires_review");
    let body = message.text || `[Incoming ${message.type} message; open WhatsApp for its content.]`;
    if (base && contact && !reasons.length) {
      const firstName = contact.full_name.trim().split(/\s+/)[0];
      try { body = renderWelcome(base.body, firstName); } catch { reasons.push("recipient_name_needs_review"); }
    }
    const status = reasons.length ? "review" : "draft";
    const [asset] = await tx.insert(marketingContentAssets).values({
      title: `web_visit_whatsapp_reply_${choice.language}__${crypto.createHash("sha256").update(message.id).digest("hex").slice(0,20)}`,
      channel: "whatsapp", language: choice.language, status, body, source: "vyva", media_assets: [], lovable_external_id: key,
      metadata: { draftKind: "whatsapp_reply_followup", inboundProvider: "meta", webhookSignatureVerified: true, inboundMessageId: message.id, inboundReplyKey: `meta:${HEALTH_PHONE_ID}:${message.id}`, receivedAt: message.receivedAt, originalInboundText: message.text, incomingMessageType: message.type, replyToMessageId: message.replyTo, senderPhoneNumberId: HEALTH_PHONE_ID, recipientPhone: message.from, contactId: contact?.id || null, websiteLeadId: welcomeMeta.websiteLeadId || null, audience, audiencePath: welcomeMeta.audiencePath || null, vertical: welcomeMeta.vertical || null, language: choice.language, languageSource: choice.languageSource, sourceTemplateId: base?.id || null, sourceTemplateTitle: base?.title || null, optOut: choice.optOut, reviewReasons: reasons, metaWhatsappSender: WHATSAPP_SENDER, requiresHumanReview: true, automationEnabled: false, deliveryEnabled: false, providerSubmission: "not_submitted" },
      design_json: { templateGroup: "whatsapp_reply_personalised", contentType: "whatsapp_reply", audience, language: choice.language, deliveryEnabled: false, automationEnabled: false },
      created_by: "meta:vyva-health-inbound", updated_by: "meta:vyva-health-inbound",
    }).onConflictDoNothing({ target: marketingContentAssets.lovable_external_id }).returning({id:marketingContentAssets.id});
    if (!asset) throw new Error("Incoming reply could not be saved; provider may retry.");
    return asset.id;
  });
}

export async function healthContactOptedOut(recipient:string, since?: Date, executor: Pick<typeof db, "execute"> = db) {
  const after = since ? sql`and created_at >= ${since.toISOString()}::timestamptz` : sql``;
  const result=await executor.execute(sql`select exists(select 1 from marketing_content_assets where metadata->>'inboundProvider'='meta' and metadata->>'senderPhoneNumberId'=${HEALTH_PHONE_ID} and metadata->>'recipientPhone'=${recipient} and metadata->>'optOut'='true' ${after}) as blocked`);
  return result.rows?.[0]?.blocked === true;
}

export async function assertHealthContactNotOptedOut(recipient:string) {
  if (await healthContactOptedOut(recipient)) throw new Error("This recipient requested no further WhatsApp messages. Resolve the opt-out before sending.");
}

export async function latestVerifiedHealthReplyAt(recipient: string) {
  const [latest] = await db.select({ receivedAt: sql<string>`${marketingContentAssets.metadata}->>'receivedAt'` })
    .from(marketingContentAssets).where(and(
      sql`${marketingContentAssets.metadata}->>'inboundProvider'='meta'`,
      sql`${marketingContentAssets.metadata}->>'webhookSignatureVerified'='true'`,
      sql`${marketingContentAssets.metadata}->>'senderPhoneNumberId'=${HEALTH_PHONE_ID}`,
      sql`${marketingContentAssets.metadata}->>'recipientPhone'=${recipient}`,
      sql`${marketingContentAssets.metadata}->>'receivedAt' is not null`,
    )).orderBy(sql`${marketingContentAssets.metadata}->>'receivedAt' desc`).limit(1);
  return Date.parse(latest?.receivedAt ?? "");
}

export async function verifyHealthReplyWindow(metadata: Record<string,unknown>, recipient: string, now=Date.now()) {
  if (metadata.inboundProvider !== "meta" || typeof metadata.inboundMessageId !== "string") throw new Error("This reply needs verified incoming evidence from VYVA health.");
  const [latest] = await db.select().from(marketingContentAssets).where(and(sql`${marketingContentAssets.metadata}->>'inboundProvider'='meta'`,sql`${marketingContentAssets.metadata}->>'senderPhoneNumberId'=${HEALTH_PHONE_ID}`,sql`${marketingContentAssets.metadata}->>'recipientPhone'=${recipient}`)).orderBy(sql`${marketingContentAssets.metadata}->>'receivedAt' desc`,desc(marketingContentAssets.created_at)).limit(1);
  const proof=record(latest?.metadata);
  const received=typeof proof.receivedAt === "string" ? Date.parse(proof.receivedAt) : NaN;
  if (!latest || proof.webhookSignatureVerified !== true || proof.inboundMessageId !== metadata.inboundMessageId || proof.originalInboundText !== metadata.originalInboundText || proof.optOut || !Number.isFinite(received) || received > now || received+86400000<=now+60000) throw new Error("The incoming message is no longer the latest verified reply, is an opt-out, or its reply window has closed.");
  return new Date(received+86400000).toISOString();
}
