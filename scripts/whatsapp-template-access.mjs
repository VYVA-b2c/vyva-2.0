// Server-side release diagnostic. Never emit response bodies, IDs, errors or tokens.
const endpoint = "https://graph.facebook.com/v27.0/1154439700568227/message_templates?fields=id&limit=1";

export async function inspectAccess(token, request = fetch) {
  if (!token?.trim()) return "missing";
  try {
    const response = await request(endpoint, {
      method: "GET",
      headers: { Authorization: "Bearer " + token.trim() },
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    const status = Number.isInteger(response.status) ? response.status : 0;
    const body = await response.json().catch(() => null);
    if (response.ok && Array.isArray(body?.data) && !body.error) return "granted";
    const code = body?.error?.code;
    if (code === 190) return "invalid-credential";
    if (code === 10 || code === 200) return "permission-denied";
    const sub = body?.error?.error_subcode;
    return `http-${status}-code-${Number.isInteger(code) ? code : 0}-sub-${Number.isInteger(sub) ? sub : 0}`;
  } catch (error) {
    if (error?.name === "TimeoutError") return "timeout";
    if (error instanceof TypeError) return "request-failed";
    return "inconclusive";
  }
}

export async function checkRelease(env, request, report) {
  if (env.VERCEL_ENV !== "production" || env.VERCEL_GIT_COMMIT_REF !== "main" ||
      !env.VERCEL_GIT_COMMIT_MESSAGE?.startsWith("Check WhatsApp template management access")) return;
  const health = await inspectAccess(env.META_VYVA_HEALTH_ACCESS_TOKEN, request);
  const general = await inspectAccess(env.META_WHATSAPP_ACCESS_TOKEN, request);
  report("WhatsApp template access: health=" + health + " general=" + general);
}
