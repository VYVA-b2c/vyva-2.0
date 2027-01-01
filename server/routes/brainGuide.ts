import type { Request, Response } from "express";

const locales = ["en", "es", "fr", "de", "it", "pt"] as const;
type Env = Record<string, string | undefined>;
const binding = (locale: string) => "VYVA_GUIDE_AGENT_" + locale.toUpperCase();
const listed = (list: string | undefined, value: string) =>
  !!value &&
  !!list
    ?.split(",")
    .map((x) => x.trim())
    .includes(value);
export function reservedGuide(id: string | undefined, env: Env = process.env) {
  return (
    !!id && locales.some((code) => env[binding(code)]?.trim() === id.trim())
  );
}
// One Brain Coach agent serves calls, scheduled sessions and this guide. The
// guide is a separate workflow route on it, selected only by session_mode.
export const BRAIN_COACH_AGENT = "agent_1801mac6p95fexzszqv43jd2qza9";
export const GUIDE_MODE = "in_app_guide";
const sharedGuide = (env: Env) => env.VYVA_GUIDE_SHARED_AGENT === "1";
type Condition = {
  type?: string;
  left?: { type?: string; name?: string };
  right?: { type?: string; value?: unknown };
  children?: Condition[];
};
type AgentInfo = {
  agent_id?: string;
  branch_id?: string;
  main_branch_id?: string;
  conversation_config?: {
    agent?: {
      language?: string;
      dynamic_variables?: {
        dynamic_variable_placeholders?: Record<string, unknown>;
      };
    };
    language_presets?: Record<string, unknown>;
  };
  platform_settings?: {
    overrides?: {
      conversation_config_override?: {
        agent?: { first_message?: boolean; language?: boolean };
      };
    };
  };
  workflow?: {
    nodes?: Record<string, { label?: string; edge_order?: string[] }>;
    edges?: Record<
      string,
      {
        source?: string;
        target?: string;
        forward_condition?: { type?: string; expression?: Condition };
      }
    >;
  };
};
// Without the guide route, the agent's default route would start a scheduled
// exercise session in the app. Refuse to connect unless the route is published.
export function supportsGuide(
  info: AgentInfo | undefined,
  lang: string,
  branch?: string,
) {
  const agent = info?.conversation_config?.agent,
    allowed =
      info?.platform_settings?.overrides?.conversation_config_override?.agent,
    nodes = info?.workflow?.nodes,
    edge = info?.workflow?.edges?.to_b2c_guide,
    order = nodes?.start_node?.edge_order ?? [],
    rule = edge?.forward_condition?.expression;
  const requires = (name: string, value: string) =>
    rule?.children?.some(
      (x) =>
        x.type === "eq_operator" &&
        x.left?.type === "dynamic_variable" &&
        x.left.name === name &&
        x.right?.type === "string_literal" &&
        x.right.value === value,
    );
  return (
    info?.agent_id === BRAIN_COACH_AGENT &&
    !!info.branch_id &&
    info.branch_id === (branch ?? info.main_branch_id) &&
    edge?.source === "start_node" &&
    nodes?.[edge.target ?? ""]?.label === "B2C in-app guide" &&
    edge.forward_condition?.type === "expression" &&
    rule?.type === "and_operator" &&
    rule.children?.length === 2 &&
    !!requires("session_mode", GUIDE_MODE) &&
    !!requires("scheduled_whatsapp", "false") &&
    order.includes("to_b2c_guide") &&
    order.indexOf("to_b2c_guide") < order.indexOf("to_b2b") &&
    Object.hasOwn(
      agent?.dynamic_variables?.dynamic_variable_placeholders ?? {},
      "session_mode",
    ) &&
    allowed?.first_message === true &&
    allowed.language === true &&
    (agent?.language === lang ||
      Object.hasOwn(info.conversation_config?.language_presets ?? {}, lang))
  );
}
// Do not use slug resolution, caller-supplied agent IDs, provider overrides or shared voice profiles.
export function guideEndpoint(env: Env, request: typeof fetch) {
  return async (req: Request, res: Response) => {
    res.set("Cache-Control", "private, no-store");
    const owner = (req as Request & { user?: { id?: string } }).user?.id;
    if (!owner) return res.sendStatus(401);
    if (
      env.VYVA_GUIDE_ENABLED === "0" ||
      (env.VYVA_GUIDE_PROFILES !== undefined &&
        !listed(env.VYVA_GUIDE_PROFILES, owner))
    )
      return res.sendStatus(403);
    const body = req.body;
    if (
      req.get("sec-fetch-site") !== "same-origin" ||
      !req.is("application/json") ||
      !body ||
      Object.getPrototypeOf(body) !== Object.prototype ||
      Object.keys(body).sort().join(",") !== "language,profile" ||
      body.profile !== owner ||
      !locales.includes(body.language)
    )
      return res.sendStatus(403);
    const lang: string = body.language;
    const shared = sharedGuide(env);
    if (
      !listed(
        env.VYVA_GUIDE_REVIEWED_LOCALES ??
          (shared ? locales.join(",") : "es,en"),
        lang,
      )
    )
      return res.sendStatus(403);
    // English is a server-managed language preset on the same dedicated guide.
    const key = binding(lang === "en" ? "es" : lang),
      agent = shared ? BRAIN_COACH_AGENT : env[key]?.trim(),
      // Review only: an unpublished version of the same agent.
      branch =
        (shared &&
          env.VERCEL_ENV !== "production" &&
          env.VYVA_GUIDE_REVIEW_BRANCH?.trim()) ||
        undefined,
      secret = env.ELEVENLABS_API_KEY;
    if (
      !secret?.trim() ||
      !agent ||
      !/^agent_[a-zA-Z0-9]{8,96}$/.test(agent) ||
      (branch !== undefined && !/^agtbrch_[a-z0-9]{8,96}$/.test(branch)) ||
      (!shared &&
        Object.entries(env).some(
          ([name, v]) => name !== key && v?.trim() === agent,
        ))
    )
      return res.sendStatus(503);
    try {
      const options = {
        headers: { "xi-api-key": secret },
        redirect: "error",
        cache: "no-store",
      } as RequestInit & { cache: "no-store" };
      if (shared) {
        const published = await request(
          "https://api.elevenlabs.io/v1/convai/agents/" +
            agent +
            (branch ? "?branch_id=" + branch : ""),
          { ...options, signal: AbortSignal.timeout(6000) },
        );
        if (!published.ok) return res.sendStatus(502);
        if (!supportsGuide((await published.json()) as AgentInfo, lang, branch))
          return res.sendStatus(503);
      }
      const result = await request(
        "https://api.elevenlabs.io/v1/convai/conversation/get-signed-url?agent_id=" +
          encodeURIComponent(agent) +
          "&include_conversation_id=true" +
          (branch ? "&branch_id=" + branch : ""),
        { ...options, signal: AbortSignal.timeout(7000) },
      );
      if (!result.ok) return res.sendStatus(502);
      const data = (await result.json()) as { signed_url?: string };
      const url = new URL(data.signed_url ?? "");
      if (
        url.origin !== "wss://api.elevenlabs.io" ||
        url.pathname !== "/v1/convai/conversation" ||
        url.username ||
        url.password ||
        url.hash ||
        url.searchParams.getAll("agent_id").length !== 1 ||
        url.searchParams.get("agent_id") !== agent ||
        !url.searchParams.get("conversation_id") ||
        url.searchParams.getAll("conversation_id").length !== 1 ||
        !url.searchParams.get("conversation_signature") ||
        url.searchParams.getAll("conversation_signature").length !== 1
      )
        return res.sendStatus(502);
      return res.json({
        signed_url: url.href,
        ...(shared ? { mode: GUIDE_MODE } : {}),
      });
    } catch {
      return res.sendStatus(502);
    }
  };
}
