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
    if (!listed(env.VYVA_GUIDE_REVIEWED_LOCALES ?? "es,en", lang))
      return res.sendStatus(403);
    // English is a server-managed language preset on the same dedicated guide.
    const key = binding(lang === "en" ? "es" : lang),
      agent = env[key]?.trim(),
      secret = env.ELEVENLABS_API_KEY;
    if (
      !secret?.trim() ||
      !agent ||
      !/^agent_[a-zA-Z0-9]{8,96}$/.test(agent) ||
      Object.entries(env).some(
        ([name, v]) => name !== key && v?.trim() === agent,
      )
    )
      return res.sendStatus(503);
    try {
      const result = await request(
        "https://api.elevenlabs.io/v1/convai/conversation/get-signed-url?agent_id=" +
          encodeURIComponent(agent) +
          "&include_conversation_id=true",
        {
          headers: { "xi-api-key": secret },
          signal: AbortSignal.timeout(7000),
          redirect: "error",
          cache: "no-store",
        } as Parameters<typeof request>[1] & { cache: "no-store" },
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
      return res.json({ signed_url: url.href });
    } catch {
      return res.sendStatus(502);
    }
  };
}
