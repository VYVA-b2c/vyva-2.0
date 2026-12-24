import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generate, locales, touchKeys, voiceKeys } from "../server/lib/brainCoach/replenish.mjs";
import { claim, owner, plan, purpose } from "../server/lib/brainSchedule.mjs";
import { hash, routeFor } from "../server/lib/privateAppointment.mjs";
import { protect } from "../server/lib/publicCheckin.mjs";
import { marketSender } from "../server/lib/brainCoachWhatsAppRoutes.js";
import { finishBrain, runBrain, spokenExercises } from "../server/routes/publicBrain.mjs";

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
const levels = [1, 2, 3, 4, 5];
const languages = ["en", "de", "es", "fr", "pt"];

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

describe("spokenExercises", () => {
  it.each(languages.flatMap((language) => levels.map((level) => [language, level] as const)))(
    "returns all eleven validated voice exercises in %s at level %i without undefined fields",
    (language, level) => {
      expect(voiceKeys).toHaveLength(11);
      const locale = locales.find((value) => value.startsWith(language + "-"));
      expect(locale).toBeDefined();
      const json = spokenExercises({ games: voiceKeys, language, voiceLevel: level }, session);
      const items = JSON.parse(json);
      expect(items).toHaveLength(11);
      for (const [index, game] of voiceKeys.entries()) {
        const item = items[index];
        const generated = generate(game, level, locale, session);
        expect(item.say).toBe(generated.prompt);
        expect(typeof item.say).toBe("string");
        expect(item.say.trim()).not.toBe("");
        if (game === "immediate_story_recall") {
          expect(Object.keys(item).sort()).toEqual(["ask", "say"]);
          expect(item.ask).not.toHaveLength(0);
          expect(item.ask).toEqual(generated.key.details.map((detail: { question: string; variants: string[] }) => ({
            question: detail.question,
            answer: detail.variants[0],
          })));
          for (const detail of item.ask) {
            expect(Object.keys(detail).sort()).toEqual(["answer", "question"]);
            expect(typeof detail.question).toBe("string");
            expect(typeof detail.answer).toBe("string");
            expect(detail.question.trim()).not.toBe("");
            expect(detail.answer.trim()).not.toBe("");
          }
        } else {
          expect(Object.keys(item).sort()).toEqual(["answer", "say"]);
          if (typeof item.answer === "number") expect(Number.isFinite(item.answer)).toBe(true);
          else {
            expect(typeof item.answer).toBe("string");
            expect(item.answer.trim()).not.toBe("");
          }
          const answerKey = generated.key;
          if (game === "curious_minds") expect(item.answer).toBe("participation");
          else if (game === "reverse_digits") expect(item.answer).toBe(answerKey.sequence.join(" "));
          else if (game === "target_count") expect(item.answer).toBe(answerKey.count);
          else if (game === "number_sequence" || game === "remaining_items") expect(item.answer).toBe(answerKey.number);
          else expect(item.answer).toBe(answerKey.primary);
        }
      }
      expect(spokenExercises({ games: voiceKeys, language, voiceLevel: level }, session)).toBe(json);
    },
  );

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
  function setActive(active: Record<string, unknown>) { metadata = { active }; }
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
  return { route, initial, setActive, active: () => metadata.active };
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
});
