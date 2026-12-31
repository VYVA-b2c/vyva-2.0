import type {} from "../types/express.js";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db.js";
import { communicationsLog, marketingContacts, marketingContentAssets } from "../../shared/schema.js";
import { WHATSAPP_SENDER, metaWhatsappGet, normalizePhone, normalizedCopy, record, renderWelcome, reviewHash, whatsappToken, whatsappManualSendingEnabled } from "../services/marketingWhatsapp.js";
import { assertHealthContactNotOptedOut, verifyHealthReplyWindow } from "../services/vyvaHealthInbound.js";

export const marketingWhatsappRouter = Router();
marketingWhatsappRouter.use(rateLimit({ windowMs: 60000, limit: 120, standardHeaders: "draft-8", legacyHeaders: false }));

// Two form submissions from the same person must not become two welcome sends.
// This also treats uncertain provider outcomes as attempts requiring human review.
async function assertNoWelcomeAttempt(recipient: string, welcomeStage: string | null, connection: Pick<typeof db, "execute"> = db) {
  if (!welcomeStage) return;
  const result = await connection.execute(sql`select exists (
    select 1 from communications_log log
    left join marketing_content_assets draft on draft.id::text=log.metadata->>'draftId'
    left join marketing_content_assets base on base.id::text=draft.metadata->>'sourceTemplateId'
    where log.channel='whatsapp' and log.recipient=${recipient}
      and log.purpose='marketing_manual_meta_whatsapp'
      and log.metadata->>'senderPhoneNumberId'=${WHATSAPP_SENDER.phoneNumberId}
      and (log.metadata->>'welcomeStage'=${welcomeStage} or (
        log.metadata->>'welcomeStage' is null and draft.metadata->>'draftKind'='website_first_welcome'
        and case when base.design_json->>'templateGroup'='web_visit_conversation_start' then 'conversation_start' else 'welcome' end=${welcomeStage}
      ))
  ) as duplicate`);
  if (result.rows?.[0]?.duplicate === true) throw new Error("A first-contact message has already been attempted for this number. Review its delivery record instead of sending the duplicate enquiry.");
}

async function review(id: string) {
  const [asset] = await db.select().from(marketingContentAssets).where(eq(marketingContentAssets.id, id)).limit(1);
  if (!asset || asset.channel !== "whatsapp") throw new Error("WhatsApp draft not found.");
  const metadata = record(asset.metadata);
  if (!["website_first_welcome", "whatsapp_reply_followup"].includes(String(metadata.draftKind)) || typeof metadata.contactId !== "string" || typeof metadata.sourceTemplateId !== "string") throw new Error("Open a personalised website enquiry or reply draft to review its recipient. Reusable templates cannot be sent directly.");
  const [contact] = await db.select().from(marketingContacts).where(eq(marketingContacts.id, metadata.contactId)).limit(1);
  const [base] = await db.select().from(marketingContentAssets).where(eq(marketingContentAssets.id, metadata.sourceTemplateId)).limit(1);
  if (!contact || !base) throw new Error("The source template or contact is missing.");
  if (contact.source !== "website_leads" || base.channel !== "whatsapp" || !["draft", "approved"].includes(base.status) || base.language !== asset.language) throw new Error("The contact, source template or language is not valid for this website draft.");
  if (metadata.draftKind === "whatsapp_reply_followup" && !["web_visit_module_followup_b2c", "web_visit_response_followup_b2c", "web_visit_plan_selection_b2c"].includes(String(record(base.design_json).templateGroup))) throw new Error("This follow-up does not use a supported reviewed template.");
  if (asset.status === "review") throw new Error("Resolve this item's review reasons and save it as a draft before sending.");
  if (contact.consent_status === "opted_out") throw new Error("This contact has opted out.");
  const recipient = normalizePhone(contact.whatsapp_number || contact.phone_number);
  if (!recipient) throw new Error("A valid international phone number is required.");
  const firstName = contact.full_name.trim().split(/\s+/)[0];
  const message = asset.body || "";
  if (!message.trim() || /{{|}}/.test(message)) throw new Error("Finish the draft and resolve its placeholders before reviewing.");
  const blockers: string[] = [];
  const website = record(record(contact.metadata).websiteLead);
  const context = record(website.lead_context);
  const welcomeStage = metadata.draftKind === "website_first_welcome" ? (record(base.design_json).templateGroup === "web_visit_conversation_start" ? "conversation_start" : "welcome") : null;
  const contactRequest = { receivedAt: typeof website.created_at === "string" ? website.created_at : typeof website.submitted_at === "string" ? website.submitted_at : contact.created_at, contactMethod: typeof context["Contact method"] === "string" ? context["Contact method"].slice(0, 100) : "Unknown", dataConsent: website.consent_given === true, storedConsentStatus: contact.consent_status };
  const local = { welcomeStage, contactRequest, draftId: id, contactId: contact.id, name: contact.full_name, recipient, sender: WHATSAPP_SENDER.phone, senderName: WHATSAPP_SENDER.name, templateId: "", templateName: base.title, language: asset.language, firstName, message, messageType: "template" as const, replyWindowExpiresAt: null as string | null, replyMenu: record(record(base.design_json).replyMenu) };
  const blocked = () => ({ ...local, sendReady: false, blockers, reviewHash: reviewHash(local) });
  if (!["draft", "approved"].includes(asset.status) || metadata.manualWhatsappAttempt) { blockers.push("This draft already has a send attempt or is not ready. Check its delivery record."); return blocked(); }
  if (!whatsappToken()) blockers.push("Meta WhatsApp API access is not connected yet.");
  if (!whatsappManualSendingEnabled()) blockers.push("VYVA health sending is disabled while setup is being completed. No messages will be sent.");
  if (blockers.length) return blocked();
  await assertHealthContactNotOptedOut(recipient);
  await assertNoWelcomeAttempt(recipient, welcomeStage);
  let windowProblem = "";
  if (metadata.draftKind === "whatsapp_reply_followup") {
    try {
      if (normalizedCopy(renderWelcome(base.body || "", firstName)) !== normalizedCopy(message)) throw new Error("This follow-up differs from the saved reviewed template. Resolve the copy before sending.");
      const replyWindowExpiresAt = await verifyHealthReplyWindow(metadata, recipient);
      const sender = await metaWhatsappGet(`${WHATSAPP_SENDER.phoneNumberId}?fields=id,display_phone_number,verified_name`);
      if (normalizePhone(sender.display_phone_number) !== WHATSAPP_SENDER.phone) throw new Error("Meta returned a different sender number.");
      const result = { ...local, senderName: sender.verified_name, messageType: "text" as const, replyWindowExpiresAt };
      return { ...result, sendReady: true, blockers: [], reviewHash: reviewHash(result) };
    } catch (error) { windowProblem = error instanceof Error ? error.message : "The WhatsApp reply window could not be verified."; }
  }
  const mapping = record(record(base.metadata).metaWhatsappTemplate);
  if (mapping.accountId && mapping.accountId !== WHATSAPP_SENDER.accountId) throw new Error("Template account mismatch.");
  if (mapping.whatsappBusinessAccountId !== WHATSAPP_SENDER.accountId || mapping.phoneNumberId !== WHATSAPP_SENDER.phoneNumberId || typeof mapping.templateId !== "string" || !/^\d+$/.test(mapping.templateId) || typeof mapping.templateName !== "string") blockers.push("This template still needs linking to an approved Meta template for the VYVA number.");
  if (mapping.templateLanguage && mapping.templateLanguage !== (asset.language === "pt" ? "pt_PT" : asset.language)) blockers.push("The Meta template language differs from this draft.");
  if (blockers.length && windowProblem) blockers.unshift(windowProblem);
  if (blockers.length) return blocked();
  try {
    const [sender, templates] = await Promise.all([
      metaWhatsappGet(`${WHATSAPP_SENDER.phoneNumberId}?fields=id,display_phone_number,verified_name`),
      metaWhatsappGet(`${WHATSAPP_SENDER.accountId}/message_templates?fields=id,name,language,status,components&name=${encodeURIComponent(String(mapping.templateName))}&limit=100`),
    ]);
    if (normalizePhone(sender.display_phone_number) !== WHATSAPP_SENDER.phone) throw new Error("Meta returned a different sender number.");
    const template = (Array.isArray(templates.data) ? templates.data : []).map(record).find(item => item.id === mapping.templateId && item.name === mapping.templateName && item.language === mapping.templateLanguage);
    if (!template || template.status !== "APPROVED") throw new Error("This Meta template is not approved for sending yet.");
    if (typeof template.id !== "string" || typeof template.name !== "string" || typeof template.language !== "string") throw new Error("Meta returned an invalid template.");
    const components = (Array.isArray(template.components) ? template.components : []).map(record);
    if (components.some(part => part.type !== "BODY")) throw new Error("Only reviewed text-only templates can be used here.");
    const body = components.find(part => part.type === "BODY")?.text;
    if (typeof body !== "string" || normalizedCopy(body) !== normalizedCopy(base.body || "")) throw new Error("The admin template differs from Meta. Update it before sending.");
    if (normalizedCopy(renderWelcome(body, firstName)) !== normalizedCopy(message)) throw new Error("This draft differs from the approved template or current contact name. Edit it to match before sending.");
    const result = { ...local, senderName: sender.verified_name, templateId: template.id, templateName: template.name, language: template.language };
    return { ...result, sendReady: true, blockers: [], reviewHash: reviewHash(result) };
  } catch (error) {
    blockers.push(error instanceof Error ? error.message : "Meta access could not be verified.");
    return blocked();
  }
}

marketingWhatsappRouter.get("/:contentId/whatsapp-review", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try { return res.json({ ok: true, review: await review(req.params.contentId) }); }
  catch (error) { return res.status(409).json({ error: error instanceof Error ? error.message : "Unable to review WhatsApp draft." }); }
});

const sendSchema = z.object({ reviewHash: z.string().regex(/^[a-f0-9]{64}$/), confirmSend: z.literal(true), consentEvidence: z.string().trim().min(10).max(1000) }).strict();
marketingWhatsappRouter.post("/:contentId/whatsapp-send", async (req, res) => {
  if (!whatsappManualSendingEnabled()) return res.status(409).json({ error: "VYVA health sending is disabled. No message was sent." });
  const parsed = sendSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Confirm the reviewed message and record permission to contact this recipient." });
  let communicationId: string | null = null;
  let providerFailure: { httpStatus: number; code: number | null; subcode: number | null; message: string; details: string } | null = null;
  try {
    const preview = await review(req.params.contentId);
    if (!preview.sendReady) return res.status(409).json({ error: preview.blockers.join(" ") });
    if (preview.reviewHash !== parsed.data.reviewHash) return res.status(409).json({ error: "The draft or recipient changed. Review it again." });
    // Claim once before contacting Meta. Never queue this item for the general dispatcher.
    communicationId = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${preview.welcomeStage ? `manual-whatsapp-welcome:${preview.recipient}:${preview.welcomeStage}` : `manual-whatsapp:${preview.draftId}`}))`);
      await assertNoWelcomeAttempt(preview.recipient, preview.welcomeStage, tx);
      const [asset] = await tx.select().from(marketingContentAssets).where(eq(marketingContentAssets.id, preview.draftId)).for("update");
      const current = record(asset?.metadata);
      if (!asset || !["draft", "approved"].includes(asset.status) || current.manualWhatsappAttempt || current.contactId !== preview.contactId || normalizedCopy(asset.body || "") !== normalizedCopy(preview.message)) throw new Error("The draft changed or already has a send attempt. Review again.");
      const [log] = await tx.insert(communicationsLog).values({ channel: "whatsapp", recipient: preview.recipient, purpose: "marketing_manual_meta_whatsapp", status: "manual_pending", body: preview.message, metadata: { draftId: asset.id, contactId: preview.contactId, websiteLeadId: current.websiteLeadId || null, welcomeStage: preview.welcomeStage, provider: "meta", senderPhoneNumberId: WHATSAPP_SENDER.phoneNumberId, templateName: preview.templateName, initiatedBy: req.user?.email || req.user?.id, consentEvidence: parsed.data.consentEvidence, templateId: preview.templateId || null, messageType: preview.messageType, templateLanguage:preview.language, replyMenu:preview.replyMenu, replyWindowExpiresAt: preview.replyWindowExpiresAt } }).returning();
      await tx.update(marketingContentAssets).set({ metadata: { ...record(asset.metadata), manualWhatsappAttempt: { communicationId: log.id, status: "pending", at: new Date().toISOString() } }, updated_at: new Date() }).where(eq(marketingContentAssets.id, asset.id));
      return log.id;
    });
    const response = await fetch(`https://graph.facebook.com/v27.0/${WHATSAPP_SENDER.phoneNumberId}/messages`, {
      method: "POST", headers: { Authorization: `Bearer ${whatsappToken()}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", to: preview.recipient.slice(1), ...(preview.messageType === "text" ? { type: "text", text: { body: preview.message, preview_url: false } } : { type: "template", template: { name: preview.templateName, language: { code: preview.language }, components: [{ type: "body", parameters: [{ type: "text", text: preview.firstName }] }] } }) }), signal: AbortSignal.timeout(15000),
    });
    const result = record(await response.json());
    const messageId = record(Array.isArray(result.messages) ? result.messages[0] : null).id;
    if (!response.ok) {
      const metaError = record(result.error);
      const safeText = (value: unknown) => typeof value === "string" ? value.replaceAll(whatsappToken(), "[redacted]").slice(0, 1000) : "";
      providerFailure = { httpStatus: response.status, code: typeof metaError.code === "number" ? metaError.code : null, subcode: typeof metaError.error_subcode === "number" ? metaError.error_subcode : null, message: safeText(metaError.message), details: safeText(record(metaError.error_data).details) };
      throw new Error(`Meta rejected this message${providerFailure.code ? ` (${providerFailure.code})` : ""}: ${providerFailure.details || providerFailure.message || "No reason supplied"}. No automatic retry was made.`);
    }
    if (!response.ok || typeof messageId !== "string") throw new Error("Meta did not confirm acceptance. Check the delivery record; do not retry automatically.");
    await db.update(communicationsLog).set({ status: "accepted", provider_message_id: messageId }).where(eq(communicationsLog.id, communicationId));
    await db.update(marketingContentAssets).set({ metadata: sql`jsonb_set(${marketingContentAssets.metadata}, '{manualWhatsappAttempt,status}', '"accepted"'::jsonb)`, updated_at: new Date() }).where(eq(marketingContentAssets.id, preview.draftId));
    return res.json({ ok: true, status: "accepted", communicationId, messageId });
  } catch (error) {
    if (communicationId) {
      await db.update(communicationsLog).set({ status: providerFailure ? "manual_failed" : "manual_unknown", ...(providerFailure ? { metadata: sql`${communicationsLog.metadata} || ${JSON.stringify({ providerFailure })}::jsonb` } : {}) }).where(eq(communicationsLog.id, communicationId));
      await db.update(marketingContentAssets).set({ metadata: sql`jsonb_set(${marketingContentAssets.metadata}, '{manualWhatsappAttempt,status}', ${JSON.stringify(providerFailure ? "rejected" : "unknown")}::jsonb)`, updated_at: new Date() }).where(eq(marketingContentAssets.id, req.params.contentId));
    }
    return res.status(409).json({ error: error instanceof Error ? error.message : "WhatsApp send could not be confirmed.", communicationId });
  }
});
