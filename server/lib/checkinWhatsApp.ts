import { createHmac } from "node:crypto";
import { z } from "zod";

// Request format shared with the console: docs/architecture/whatsapp-check-ins.md
// in B2B-Vyva/OS-final. Change both sides together.
export const checkinPurpose = "scheduled_whatsapp_checkin";
export const checkinReplyPurpose = "scheduled_whatsapp_checkin_reply";
export const callMePayload = "vyva_call_me";

const occurrence = z.string().regex(/^[a-f0-9]{64}$/);
const phone = z.string().regex(/^\+[1-9]\d{7,14}$/);
const market = z.string().regex(/^[A-Z]{2}$/);
const language = z.enum(["en_GB", "de", "es", "fr", "pt_PT"]);
const name = z.string().trim().min(1).max(100).refine(value => !/[\r\n\t]| {5}/.test(value));
const template = { language, callMe: z.boolean(), market, transitionalMarket: market.optional() };

export const checkinPreflight = z.object({ type: z.literal("checkin_preflight"), ...template }).strict();
export const checkinSend = z.object({ type: z.literal("checkin"), ...template, occurrence, phone,
  senderRoute: z.string().regex(/^[a-z0-9_]{1,60}$/), parameters: z.tuple([name]) }).strict();
export const checkinReply = z.object({ type: z.literal("checkin_reply"), occurrence, phone,
  replyTo: z.string().regex(/^wamid\.[\w+=/-]{1,250}$/), text: z.string().trim().min(1).max(1000) }).strict();
export type CheckinOperation = z.infer<typeof checkinPreflight> | z.infer<typeof checkinSend> | z.infer<typeof checkinReply>;

/** Off unless switched on. Replies to check-ins already sent are still passed to the console. */
export const checkinSendingEnabled = (env = process.env) => env.VYVA_CHECKIN_WHATSAPP_ENABLED === "1";

export const checkinTemplateName = (callMe: boolean) => callMe ? "vyva_checkin_call_v1" : "vyva_checkin_v1";

const approvedTemplate = z.object({ name: z.string(), language: z.string(), status: z.literal("APPROVED"), category: z.literal("UTILITY"),
  components: z.array(z.object({ type: z.string(), text: z.string().optional(), buttons: z.array(z.object({ type: z.string() })).optional() })) });

/** The approved copy must take one name and have the button only when it was asked for. */
export function checkinTemplateReady(value: unknown, wanted: { language: string; callMe: boolean }) {
  const parsed = approvedTemplate.safeParse(value);
  if (!parsed.success || parsed.data.name !== checkinTemplateName(wanted.callMe) || parsed.data.language !== wanted.language) return false;
  const body = parsed.data.components.find(component => component.type === "BODY")?.text ?? "";
  const buttons = parsed.data.components.flatMap(component => component.buttons ?? []);
  return body.match(/{{[^}]*}}/g)?.join() === "{{1}}" &&
    (wanted.callMe ? buttons.length === 1 && buttons[0].type === "QUICK_REPLY" : buttons.length === 0);
}

export function checkinMessage(request: z.infer<typeof checkinSend>) {
  return { messaging_product: "whatsapp", to: request.phone.slice(1), type: "template",
    template: { name: checkinTemplateName(request.callMe), language: { code: request.language }, components: [
      { type: "body", parameters: request.parameters.map(text => ({ type: "text", text })) },
      ...(request.callMe ? [{ type: "button", sub_type: "quick_reply", index: "0", parameters: [{ type: "payload", payload: callMePayload }] }] : []),
    ] } };
}

const programmeStop = /^(stop|baja|arrêt|arreter|arrêter|cancelar|annuler|parar|stopp|abbrechen) (wellness|bien[- ][eê]tre|bienestar|bem[- ]estar|wohlbefinden|wohlfühlen|brain|brain coach|med)[.!]?$/i;

/** "STOP WELLNESS", "STOP BRAIN" or "STOP MED": ends that programme only. The same words are accepted by
 * wellnessSchedule.mjs, brainSchedule.mjs and medReminder.mjs, which act on them. */
export const stopsOneProgramme = (text: string) => programmeStop.test(text.normalize("NFC").replace(/\s+/g, " ").trim());

export type CheckinEvent =
  | { type: "press"; reference: string; id: string; from: string }
  | { type: "reply"; reference: string; id: string; from: string; text: string }
  | { type: "status"; reference: string; status: "sent" | "delivered" | "read" | "failed" };

export const signCheckinEvent = (key: string, time: string, body: string) =>
  createHmac("sha256", key).update(`checkin-inbound-v1\n${time}\n${body}`).digest("hex");
