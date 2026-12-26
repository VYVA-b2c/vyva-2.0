import { hasPersonalNumber, type AdvisorLanguage, type AdvisorSessionStart, type AdvisorTopic } from "../../../shared/personalAdvisor.js";
import { advisorCanStart, type AdvisorConfig } from "./config.js";
import { signAdvisorSession } from "./credentials.js";
import { createSession, type AdvisorOwner, type Queryable } from "./store.js";

export class AdvisorUnavailable extends Error {}
export class AdvisorLimitReached extends Error {}

export type AdvisorVariables = {
  preferredName?: string | null; country?: string; budget?: string; priorities?: string[]; practicalNeeds?: string;
  currentRequest?: string; previousComparisons?: string[]; remember: boolean;
};

/** Unknown values become "none" so the agent never sees an empty slot or a stray template marker. */
const variable = (value: string | null | undefined, max: number) => {
  const text = (value ?? "").normalize("NFKC").replace(/[{}]/g, "").replace(/\s+/g, " ").trim().slice(0, max).trim();
  return text && !hasPersonalNumber(text) ? text : "none";
};

export function advisorDynamicVariables(input: AdvisorVariables, language: AdvisorLanguage) {
  const remembered = (value: string | undefined, max: number) => (input.remember ? variable(value, max) : "none");
  return {
    preferred_name: variable(input.preferredName, 60),
    preferred_language: language,
    country: variable(input.country, 2),
    jurisdiction: "unknown", // Never derived. The agent asks for each letter, contract or benefit.
    location: "none",
    budget_range: remembered(input.budget, 60),
    accessibility_preferences: remembered(input.practicalNeeds, 200),
    current_request: variable(input.currentRequest, 200),
    priority_criteria: remembered(input.priorities?.join(", "), 200),
    previous_comparisons: remembered(input.previousComparisons?.slice(0, 3).join("; "), 600),
    memory_consent: input.remember ? "granted" : "not_granted",
    research_status: "unavailable",
  };
}

async function signedUrl(agentId: string, apiKey: string) {
  const response = await fetch(`https://api.elevenlabs.io/v1/convai/conversation/get-signed-url?agent_id=${encodeURIComponent(agentId)}`,
    { headers: { "xi-api-key": apiKey }, signal: AbortSignal.timeout(8_000) });
  const url = response.ok ? ((await response.json()) as { signed_url?: unknown }).signed_url : null;
  if (typeof url !== "string" || !url.startsWith("wss://")) throw new AdvisorUnavailable(`signed url ${response.status}`);
  return url;
}

export async function startAdvisorSession(db: Queryable, config: AdvisorConfig, input: {
  owner: AdvisorOwner; language: AdvisorLanguage; topics: AdvisorTopic[]; variables: AdvisorVariables;
}): Promise<AdvisorSessionStart> {
  if (!advisorCanStart(config)) throw new AdvisorUnavailable("not configured");
  // Recorded first, so a replayed bridge token or a used-up daily limit never reaches the provider.
  const session = await createSession(db, input.owner, input.language, input.topics);
  if (!session) throw new AdvisorLimitReached();
  const url = await signedUrl(config.agentId, config.apiKey).catch((error) => {
    throw error instanceof AdvisorUnavailable ? error : new AdvisorUnavailable("signed url failed");
  });
  return {
    session_id: session.id,
    signed_url: url,
    dynamic_variables: {
      ...advisorDynamicVariables(input.variables, input.language),
      secret__advisor_session: await signAdvisorSession(session.id, config.sessionSecret),
    },
    conversation_config_override: { agent: { language: input.language } },
    expires_at: session.expiresAt.toISOString(),
  };
}
