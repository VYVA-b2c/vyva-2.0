import { createHash } from "node:crypto";
import express, { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { pool } from "../db.js";
import {
  ADVISOR_CATEGORIES, ADVISOR_LANGUAGES, ADVISOR_TOPICS, advisorCostSchema, compareAdvisorCosts, hasPersonalNumber, type AdvisorTopic,
} from "../../shared/personalAdvisor.js";
import { advisorConfig } from "../lib/personalAdvisor/config.js";
import { secretMatches, verifyAdvisorBridge, verifyAdvisorSession } from "../lib/personalAdvisor/credentials.js";
import { AdvisorLimitReached, AdvisorUnavailable, startAdvisorSession } from "../lib/personalAdvisor/session.js";
import { bindSession, saveCalculation, saveComparison, type AdvisorSession } from "../lib/personalAdvisor/store.js";

// Machine endpoints: the voice agent's tools and the B2B console bridge. Neither accepts a user login.
const text = (max: number) => z.string().trim().min(1).max(max);
const conversation = { conversation_id: z.string().regex(/^[\w.:-]{1,220}$/) };
const language = z.enum(ADVISOR_LANGUAGES);
const envelope = (status: string, extra: Record<string, unknown> = {}) => ({ status, ...extra, checked_at: new Date().toISOString() });

type Reply = Record<string, unknown>;
type Tool = { topics?: AdvisorTopic[]; schema: z.ZodTypeAny; run: (session: AdvisorSession, input: unknown) => Promise<Reply> | Reply };
/** `topics`: at least one of these must be switched on for the session. */
const tool = <S extends z.ZodTypeAny>(definition: {
  topics?: AdvisorTopic[]; schema: S; run: (session: AdvisorSession, input: z.output<S>) => Promise<Reply> | Reply;
}) => definition as Tool;
// No search provider has been approved, so nothing is searched and the agent is told so.
const research = () => envelope("unavailable", { reason_code: "disabled" });
const searched = z.object({ ...conversation, language }).passthrough();

const tools: Record<string, Tool> = {
  "official-sources": tool({ topics: ["benefits", "letters", "bills"], schema: searched, run: research }),
  "web-research": tool({ schema: searched, run: research }),
  products: tool({ topics: ["purchases"], schema: searched, run: research }),
  residences: tool({ topics: ["care"], schema: searched, run: research }),
  "local-services": tool({ topics: ["home_services", "care"], schema: searched, run: research }),
  cost: tool({
    schema: advisorCostSchema,
    async run(session, input) {
      const calculation = compareAdvisorCosts(input);
      await saveCalculation(pool, session.id, calculation);
      return envelope("ok", { calculation });
    },
  }),
  document: tool({
    topics: ["letters", "bills"],
    schema: z.object({ focus: z.enum(["overview", "deadline", "amounts", "requested_actions", "cancellation_and_renewal", "difficult_terms"]), language }).strict(),
    run: ({ document }) => (document ? envelope("ok", { document }) : envelope("no_results", { reason_code: "no_document_in_session" })),
  }),
  comparisons: tool({
    schema: z.object({
      title: text(80), request_category: z.enum(ADVISOR_CATEGORIES), jurisdiction: z.string().max(10).optional(),
      result_ids: z.array(z.string().max(100)).max(3), priorities: z.array(text(120)).max(5).optional(),
      questions_to_ask: z.array(text(240)).max(8), person_agreed: z.boolean(), language,
    }).strict(),
    async run(session, input) {
      if (!input.person_agreed) return envelope("refused", { reason_code: "agreement_required" });
      if (session.realm !== "b2c" || !session.profile_id) return envelope("unavailable", { reason_code: "not_supported" });
      // Search results do not exist yet, so an id can only be invented. Only calculated figures can be saved.
      if (input.result_ids.length) return envelope("refused", { reason_code: "unknown_result" });
      if (!session.calculation) return envelope("refused", { reason_code: "nothing_to_save" });
      const written = [input.title, ...(input.priorities ?? []), ...input.questions_to_ask, ...session.calculation.options.map((option) => option.label)];
      if (written.some(hasPersonalNumber)) return envelope("refused", { reason_code: "personal_data" });
      const key = createHash("sha256").update(JSON.stringify([session.id, session.calculation])).digest("hex");
      await saveComparison(pool, {
        profileId: session.profile_id, sessionId: session.id, key, title: input.title, category: input.request_category, language: input.language,
        content: { calculation: session.calculation, priorities: input.priorities ?? [], questions: input.questions_to_ask },
      });
      return envelope("ok");
    },
  }),
};

const json = [
  (req: Request, res: Response, next: NextFunction) => (req.is("application/json") ? next() : res.sendStatus(415)),
  express.json({ limit: "16kb" }),
];

export const advisorToolsRouter = Router();
advisorToolsRouter.use((_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
advisorToolsRouter.post("/:tool", ...json, async (req, res) => {
  const requested = Object.hasOwn(tools, req.params.tool) ? tools[req.params.tool] : null;
  if (!requested) return res.sendStatus(404);
  const config = advisorConfig();
  if (!config.enabled) return res.json(envelope("unavailable", { reason_code: "disabled" }));
  if (!secretMatches(req.get("x-vyva-tool-secret"), config.toolSecret)) return res.sendStatus(401);
  const sessionId = await verifyAdvisorSession(req.get("x-vyva-session-token"), config.sessionSecret);
  if (!sessionId) return res.sendStatus(401);
  const { conversation_id: conversationId, ...body } = req.body ?? {};
  const bound = z.object(conversation).safeParse({ conversation_id: conversationId });
  if (!bound.success) return res.status(400).json({ error: "invalid_request" });
  try {
    const session = await bindSession(pool, sessionId, bound.data.conversation_id);
    if (session === "ended") return res.sendStatus(401);
    if (session === "other_conversation") return res.sendStatus(403);
    if (["user_id", "profile_id", "participant_id", "person_id", "workspace_id", "organisation_id"].some((field) => Object.hasOwn(body, field))) {
      console.warn("[advisor tools] identity field refused", { session: session.id, tool: req.params.tool });
      return res.status(400).json({ error: "invalid_request" });
    }
    const parsed = requested.schema.safeParse(requested.schema === searched ? { ...body, ...bound.data } : body);
    if (!parsed.success) return res.status(400).json({ error: "invalid_request" });
    const result = requested.topics && !requested.topics.some((topic) => session.topics.includes(topic))
      ? envelope("refused", { reason_code: "topic_not_enabled" })
      : await requested.run(session, parsed.data);
    console.info("[advisor tools]", { session: session.id, tool: req.params.tool, status: result.status });
    return res.json(result);
  } catch (error) {
    console.error("[advisor tools]", req.params.tool, error instanceof Error ? error.message : "failed");
    return res.json(envelope("unavailable", { reason_code: "internal_error" }));
  }
});

const bridgeBody = z.object({
  preferred_language: language, topics: z.array(z.enum(ADVISOR_TOPICS)).min(1).max(ADVISOR_TOPICS.length),
  preferred_name: z.string().max(60).optional(), country: z.enum(["", "ES", "FR", "DE", "PT"]).optional(),
  current_request: z.string().max(200).optional(), memory_consent: z.boolean(),
  budget_range: z.string().max(60).optional(), accessibility_preferences: z.string().max(200).optional(),
  priority_criteria: z.array(z.string().max(60)).max(6).optional(),
}).strict();

export function sendAdvisorStartError(res: Response, error: unknown) {
  if (error instanceof AdvisorLimitReached) return res.status(429).json({ code: "advisor_limit_reached" });
  if (!(error instanceof AdvisorUnavailable)) console.error("[advisor session]", error instanceof Error ? error.message : "failed");
  return res.status(503).json({ code: "advisor_unavailable" });
}

export const advisorBridgeRouter = Router();
advisorBridgeRouter.post("/session", ...json, async (req, res) => {
  res.set("Cache-Control", "no-store");
  const config = advisorConfig();
  if (!config.enabled || !config.b2bEnabled) return res.status(503).json({ code: "advisor_unavailable" });
  const claims = await verifyAdvisorBridge(req.get("authorization")?.replace(/^Bearer /, ""), config.bridgeSecret);
  if (!claims) return res.sendStatus(401);
  const body = bridgeBody.safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: "invalid_request" });
  const input = body.data;
  try {
    return res.json(await startAdvisorSession(pool, config, {
      owner: { realm: "b2b", ...claims }, language: input.preferred_language, topics: input.topics,
      variables: {
        preferredName: input.preferred_name, country: input.country, currentRequest: input.current_request, remember: input.memory_consent,
        budget: input.budget_range, practicalNeeds: input.accessibility_preferences, priorities: input.priority_criteria,
      },
    }));
  } catch (error) {
    return sendAdvisorStartError(res, error);
  }
});
