import { templates } from "./brain-coach-v1.mjs";

const endpoint = "https://graph.facebook.com/v27.0/1154439700568227/message_templates";
const key = t => t.name + "/" + t.language;
const status = s => /^(PENDING|APPROVED|REJECTED|PAUSED|DISABLED|IN_APPEAL|PENDING_DELETION|LIMIT_EXCEEDED)$/.test(s) ? s : "UNKNOWN";
const numeric = n => Number.isInteger(n) ? n : 0;

// One bounded release. Never send messages, update existing entries or follow paging URLs.
export async function submit(env, request, report, now = Date.now()) {
  if (env.VERCEL_ENV !== "production" || env.VERCEL_GIT_COMMIT_REF !== "main" ||
      env.VERCEL_GIT_COMMIT_MESSAGE?.split("\n")[0] !== "Submit VYVA health Brain Coach v1 templates for review" ||
      now >= Date.parse("2026-12-16T00:00:00Z")) return;
  const token = env.META_VYVA_HEALTH_ACCESS_TOKEN?.trim();
  if (!token || templates.length !== 15 || new Set(templates.map(key)).size !== 15) return report("BC1 blocked");
  const call = async (suffix, template) => {
    try {
      const res = await request(endpoint + suffix, {
        method: template ? "POST" : "GET", redirect: "error", signal: AbortSignal.timeout(10000),
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: template ? JSON.stringify(template) : undefined
      });
      const json = await res.json();
      if (res.ok && json && !json.error) return json;
      return { failure: [numeric(res.status), numeric(json?.error?.code), numeric(json?.error?.error_subcode)].join("-") };
    } catch { return { failure: "unconfirmed" }; }
  };
  async function list(name) {
    const data = await call("?name=" + name + "&fields=name,language,status,category&limit=100");
    if (!Array.isArray(data.data) || data.paging?.next || data.data.some(t=>!t?.language || !t?.name)) {
      report("BC1 list " + name + " " + (data.failure || "incomplete"));
      return null;
    }
    return new Map(data.data.filter(t=>t.name===name).map(t=>[key(t),t]));
  }
  for (const name of new Set(templates.map(t=>t.name))) {
    const before = await list(name);
    if (!before) return;
    const batch = templates.filter(t=>t.name===name);
    for (const t of batch) {
      if (before.has(key(t))) continue;
      const result = await call("", t);
      report("BC1 create " + key(t) + " " + (result.id ? status(result.status) : result.failure || "unconfirmed"));
      if (!result.id && !result.failure?.startsWith("400-")) break;
    }
    const after = await list(name);
    if (after) for (const t of batch) {
      const found = after.get(key(t));
      report("BC1 verify " + key(t) + " " + (found ? status(found.status) + (found.category==="UTILITY" ? "-utility" : "-other") : "missing"));
    }
  }
}
