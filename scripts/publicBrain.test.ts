import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { touchKeys, voiceKeys } from "../server/lib/brainCoach/replenish.mjs";
import { claim, owner, plan, purpose } from "../server/lib/brainSchedule.mjs";
import { hash, routeFor } from "../server/lib/privateAppointment.mjs";
import { protect } from "../server/lib/publicCheckin.mjs";
import { marketSender } from "../server/lib/brainCoachWhatsAppRoutes.js";
import { spokenSession } from "../server/lib/brainCoach/spokenCalls.mjs";
import { finishBrain, runBrain } from "../server/routes/publicBrain.mjs";

const { query, graph, fetchMock } = vi.hoisted(() => ({
  query: vi.fn(),
  graph: vi.fn(),
  fetchMock: vi.fn(),
}));

vi.mock("../server/db.js", () => ({ pool: { query } }));
vi.mock("../server/routes/privateAppointment.js", () => ({ graph }));
vi.mock("../server/routes/vyvaHealthScheduledLive.js", () => ({
  liveScheduledRelayKey: () => "synthetic-relay-key",
  scheduledContactOptedOut: async () => false,
}));
vi.mock("../server/lib/contactPolicyStore.js", () => ({
  getContactPolicyForDeployment: async () => ({ quietHoursEnd: "08:00" }),
}));
vi.mock("../server/lib/outboundDecision.js", () => ({
  outboundDecision: () => ({ decided_channel: "voice_outbound" }),
}));

const now = Date.parse("2027-03-24T11:00:00Z");
const phone = "+34600000000";
const key = "7".repeat(64);
const inAppAgent = "agent_fixture_in_app";
const scheduleAgent = "agent_fixture_schedule";
const session = "fixture-stable-session";

beforeEach(() => {
  vi.spyOn(Date, "now").mockReturnValue(now);
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("B2C_CHECKIN_SCHEDULE_KEY", key);
  vi.stubEnv("BC_WHATSAPP_MARKETS", JSON.stringify({ ES: "health227" }));
  vi.stubEnv("BC_WHATSAPP_SENDERS", undefined);
  vi.stubEnv("META_VYVA_HEALTH_ACCESS_TOKEN", "fixture-token");
  vi.stubEnv("META_VYVA_HEALTH_APP_SECRET", "fixture-secret");
  vi.stubEnv("META_VYVA_HEALTH_SEND_ENABLED", "1");
  vi.stubEnv("ELEVENLABS_API_KEY", "fixture-api-key");
  vi.stubEnv("CRON_SECRET", "fixture-cron-secret");
  vi.stubEnv("ELEVENLABS_BRAIN_COACH_AGENT_ID", inAppAgent);
  vi.stubEnv("ELEVENLABS_BRAIN_SCHEDULE_AGENT_ID", scheduleAgent);
  vi.stubEnv("PRIVATE_CHECKIN_TRUNK_HASH", hash("sip.example.test|fixture-trunk"));
  query.mockReset();
  graph.mockReset().mockRejectedValue(new Error("Unexpected WhatsApp operation"));
  fetchMock.mockReset().mockRejectedValue(new Error("Unexpected provider request"));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const spokenExercises = (p: { games: string[]; language: string; voiceLevel: number | null }, id: string) =>
  spokenSession(p, id, undefined).exercises;

describe("spokenExercises", () => {
  it("returns none for touch-only sessions and preserves the order of voice games in a mixed session", () => {
    expect(spokenExercises({ games: touchKeys, language: "en", voiceLevel: null }, session)).toBe("none");
    const mixed = { games: [touchKeys[0], "opposites", touchKeys[1], "reverse_digits"], language: "en", voiceLevel: 3 };
    expect(JSON.parse(spokenExercises(mixed, session))).toEqual(
      JSON.parse(spokenExercises({ ...mixed, games: ["opposites", "reverse_digits"] }, session)),
    );
  });

  it("retries keep the session ID and repeat exactly the same exercises", () => {
    const p = voicePlan();
    const { state: first } = claim({ ...p, due: now, attempt: 0 }, now);
    const { state: retry } = claim({ ...first, due: now + 600000, attempt: 1 }, now + 600000);
    expect(retry.call).not.toBe(first.call);
    expect(retry.session).toBe(first.session);
    expect(spokenExercises(retry, retry.session)).toBe(spokenExercises(first, first.session));
  });
});

function voicePlan() {
  const p = plan({ phone, language: "en", consent: true, days: [3], time: "21:30", start: "2027-03-24", end: null,
    mode: "voice", channel: "phone", games: [...voiceKeys], voiceLevel: 3, touchLevel: null, retries: 2, delay: 10 }, now);
  if (!p) throw new Error("Invalid synthetic schedule");
  return p;
}

function scheduleFixture() {
  const sender = marketSender("ES")!;
  const route = routeFor(phone, { ...process.env, PRIVATE_CHECKIN_MARKET: "ES" }, [sender]);
  if (!route) throw new Error("Missing synthetic route");
  const id = owner(key, phone).id;
  const initial = { ...voicePlan(), due: now, attempt: 0, number: protect(key, phone), sender: route.phoneId, line: route.line };
  let metadata: Record<string, Record<string, unknown>> = { active: { ...claim(initial, now).state, outcome: "dispatched", conversation: "fixture-conversation" } };
  function setActive(active: Record<string, unknown>, heard?: Record<string, unknown>) { metadata = { active, ...(heard ? { heard } : {}) }; }
  query.mockImplementation(async (sql: string, args: unknown[]) => {
    if (sql.startsWith("update communications_log set metadata=metadata-")) return { rows: [] };
    if (sql.startsWith("select id,metadata from communications_log")) return { rows: [{ id, metadata }] };
    if (sql.startsWith("select metadata from communications_log")) {
      expect(args).toEqual([id, purpose]);
      return { rows: [{ metadata }] };
    }
    if (sql.startsWith("update communications_log set metadata=$4::jsonb")) {
      expect(args.slice(0, 3)).toEqual([id, purpose, JSON.stringify(metadata)]);
      metadata = JSON.parse(args[3] as string);
      return { rows: [{ id }] };
    }
    throw new Error("Unexpected query");
  });
  return { route, initial, setActive, active: () => metadata.active, heard: () => metadata.heard as { session: string; picked: Record<string, string>; games: Record<string, string> } };
}

function completedEvent(fixture: ReturnType<typeof scheduleFixture>, agentId: string) {
  return { type: "post_call_transcription", data: {
    agent_id: agentId, conversation_id: fixture.active().conversation, status: "done",
    metadata: { phone_call: { direction: "outbound", external_number: phone, agent_number: "+" + fixture.route.digits } },
    conversation_initiation_client_data: { dynamic_variables: { appointment_id: fixture.active().call } },
  } };
}

describe("scheduled agent", () => {
  it("finishBrain accepts the scheduled agent's matching result and ignores the in-app agent", async () => {
    const f = scheduleFixture();
    await finishBrain(completedEvent(f, inAppAgent));
    expect(query).not.toHaveBeenCalled();
    expect(f.active().outcome).toBe("dispatched");
    await finishBrain(completedEvent(f, scheduleAgent));
    expect(f.active().outcome).toBe("done");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(graph).not.toHaveBeenCalled();
  });

  it("finishBrain retains the in-app agent fallback when the scheduled agent is unset", async () => {
    vi.stubEnv("ELEVENLABS_BRAIN_SCHEDULE_AGENT_ID", "");
    const f = scheduleFixture();
    await finishBrain(completedEvent(f, inAppAgent));
    expect(f.active().outcome).toBe("done");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(graph).not.toHaveBeenCalled();
  });

  it("dispatch sends the exact session-seeded voice exercises to the configured schedule agent", async () => {
    const f = scheduleFixture();
    f.setActive(f.initial);
    const base = "https://api.elevenlabs.io/v1/convai/";
    let payload!: { agent_id: string; conversation_initiation_client_data: { dynamic_variables: Record<string, string> } };
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === base + "phone-numbers") return Response.json([
        { phone_number_id: f.route.line, phone_number: "+" + f.route.digits, supports_outbound: true, provider: "sip_trunk",
          outbound_trunk: { username: "fixture-trunk", address: "sip.example.test", has_auth_credentials: true } },
        { phone_number: "+34000004672", outbound_trunk: { username: "fixture-protected" } },
      ]);
      if (url === base + "agents/" + scheduleAgent) return Response.json({ agent_id: scheduleAgent,
        platform_settings: { overrides: { conversation_config_override: { agent: { language: true } } } },
        conversation_config: { agent: { language: "en" } },
      });
      if (url === base + "sip-trunk/outbound-call") {
        payload = JSON.parse(init?.body as string);
        return Response.json({ success: true, conversation_id: "fixture-dispatched" });
      }
      throw new Error("Unexpected synthetic provider request");
    });
    await runBrain();
    expect(payload.agent_id).toBe(scheduleAgent);
    expect(payload.conversation_initiation_client_data.dynamic_variables.voice_exercises).toBe(spokenExercises(f.active(), f.active().session));
    expect(payload.conversation_initiation_client_data.dynamic_variables.session_id).toBe(f.active().session);
    expect(f.active().conversation).toBe("fixture-dispatched");
    expect(graph).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  // Every provider reply is synthetic; no call is placed.
  function provider(f: ReturnType<typeof scheduleFixture>) {
    const base = "https://api.elevenlabs.io/v1/convai/", calls: Record<string, string>[] = [];
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === base + "phone-numbers") return Response.json([
        { phone_number_id: f.route.line, phone_number: "+" + f.route.digits, supports_outbound: true, provider: "sip_trunk",
          outbound_trunk: { username: "fixture-trunk", address: "sip.example.test", has_auth_credentials: true } },
        { phone_number: "+34000004672", outbound_trunk: { username: "fixture-protected" } },
      ]);
      if (url === base + "agents/" + scheduleAgent) return Response.json({ agent_id: scheduleAgent,
        platform_settings: { overrides: { conversation_config_override: { agent: { language: true } } } },
        conversation_config: { agent: { language: "en" } } });
      if (url === base + "sip-trunk/outbound-call") {
        calls.push(JSON.parse(init?.body as string).conversation_initiation_client_data.dynamic_variables);
        return Response.json({ success: true, conversation_id: "fixture-" + calls.length });
      }
      throw new Error("Unexpected synthetic provider request");
    });
    return calls;
  }
  const said = (call: Record<string, string>) => (JSON.parse(call.voice_exercises) as { say: string }[]).map((item) => item.say);
  const missed = (f: ReturnType<typeof scheduleFixture>) => {
    const event = completedEvent(f, scheduleAgent);
    return { ...event, data: { ...event.data, status: "failed", failure_reason: "no-answer" } };
  };

  it("repeats the exercises on a retry, and never in a later session", async () => {
    const f = scheduleFixture(), calls = provider(f);
    f.setActive({ ...f.initial, retries: 1 });
    await runBrain();
    await finishBrain(missed(f));
    expect(f.active()).toMatchObject({ attempt: 1, unanswered: true });
    const later = f.active().due as number;
    vi.mocked(Date.now).mockReturnValue(later);
    await runBrain();
    expect(calls).toHaveLength(2);
    expect(calls[1].session_id).toBe(calls[0].session_id);
    expect(calls[1].voice_exercises).toBe(calls[0].voice_exercises);
    await finishBrain(completedEvent(f, scheduleAgent));
    expect(f.active()).toMatchObject({ outcome: "done", unanswered: false });
    vi.mocked(Date.now).mockReturnValue(f.active().due as number);
    await runBrain();
    expect(calls[2].session_id).not.toBe(calls[0].session_id);
    expect(said(calls[2]).filter((text) => said(calls[0]).includes(text))).toEqual([]);
    expect(Object.keys(f.heard().games)).toHaveLength(voiceKeys.length);
  });

  it("does not use up exercises when every attempt was missed", async () => {
    const f = scheduleFixture(), calls = provider(f);
    f.setActive({ ...f.initial, retries: 0 });
    await runBrain();
    await finishBrain(missed(f));
    vi.mocked(Date.now).mockReturnValue(f.active().due as number);
    await runBrain();
    expect(calls).toHaveLength(2);
    expect(f.heard().games).toEqual({});
  });

  it("keeps earlier history and discards missed picks across rebooking", async () => {
    const f = scheduleFixture(), calls = provider(f);
    f.setActive({ ...f.initial, retries: 0 });
    await runBrain();
    await finishBrain(completedEvent(f, scheduleAgent));
    const later = f.active().due as number;
    vi.mocked(Date.now).mockReturnValue(later);
    await runBrain();
    const previousHistory = f.heard().games;
    expect(Object.keys(previousHistory)).toHaveLength(voiceKeys.length);
    await finishBrain(missed(f));
    expect(f.heard().picked).toEqual({});
    // Confirmation replaces active and preserves the top-level schedule fields.
    f.setActive({ ...f.initial, due: later, retries: 0 }, f.heard());
    await runBrain();
    expect(calls).toHaveLength(3);
    expect(f.heard().games).toEqual(previousHistory);
  });

  it("places no call when a voice booking has nothing new, and records why", async () => {
    const f = scheduleFixture(), calls = provider(f);
    const p = { games: ["curious_minds"], language: "en", voiceLevel: 3 };
    let heard: ReturnType<typeof spokenSession>["heard"] | undefined;
    for (let i = 0; i < 80; i++) heard = spokenSession(p, "used-" + i, heard).heard;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    f.setActive({ ...f.initial, games: p.games }, heard);
    await runBrain();
    expect(calls).toEqual([]);
    expect(f.active()).toMatchObject({ outcome: "no_exercises", conversation: null });
    expect(f.active().due).toBeGreaterThan(now);
    expect(warn).toHaveBeenCalledWith("brain_exercises_short", "en", 3, "curious_minds");
    expect(JSON.stringify(warn.mock.calls)).not.toContain("600000000");
  });
});
