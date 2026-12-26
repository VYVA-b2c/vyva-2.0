// Personal Advisor switches. Everything is off until it is set explicitly; a malformed value counts as missing.
type Env = NodeJS.ProcessEnv;
const strong = (value?: string) => (value && value.trim().length >= 32 ? value.trim() : null);

export function advisorConfig(env: Env = process.env) {
  const agentId = env.ELEVENLABS_ADVISOR_AGENT_ID?.trim() ?? "";
  return {
    enabled: env.PERSONAL_ADVISOR_ENABLED === "true",
    b2bEnabled: env.PERSONAL_ADVISOR_B2B_ENABLED === "true",
    agentId: /^agent_[A-Za-z0-9]{10,}$/.test(agentId) ? agentId : null,
    apiKey: env.ELEVENLABS_API_KEY?.trim() || null,
    toolSecret: strong(env.ELEVENLABS_ADVISOR_TOOL_SECRET),
    sessionSecret: strong(env.ADVISOR_SESSION_SECRET),
    bridgeSecret: strong(env.ADVISOR_BRIDGE_JWT_SECRET),
  };
}
export type AdvisorConfig = ReturnType<typeof advisorConfig>;

/** A conversation starts only when every part is in place, never half configured. */
export function advisorCanStart(config: AdvisorConfig): config is AdvisorConfig & {
  agentId: string; apiKey: string; toolSecret: string; sessionSecret: string;
} {
  return Boolean(config.enabled && config.agentId && config.apiKey && config.toolSecret && config.sessionSecret);
}

/** Names and states only. Never a value. */
export function advisorReadiness(config: AdvisorConfig) {
  const ready = (value: unknown) => (value ? "ready" : "missing");
  const on = (value: boolean) => (value ? "ready" : "disabled");
  return {
    service: on(config.enabled),
    agent: ready(config.agentId),
    elevenlabs_key: ready(config.apiKey),
    tool_secret: ready(config.toolSecret),
    session_secret: ready(config.sessionSecret),
    b2b: on(config.b2bEnabled),
    b2b_bridge_secret: ready(config.bridgeSecret),
    research: "disabled", // No provider has been approved or connected.
    can_start: advisorCanStart(config),
  };
}
