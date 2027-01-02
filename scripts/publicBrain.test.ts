import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { forwardScheduledCallingOffers } from "../server/routes/vyvaHealthPrivateCalling.js";
import { generate, locales, touchKeys, voiceKeys } from "../server/lib/brainCoach/replenish.mjs";
import { claim, owner, plan, purpose } from "../server/lib/brainSchedule.mjs";
import { hash, routeFor } from "../server/lib/privateAppointment.mjs";
import { protect } from "../server/lib/publicCheckin.mjs";
import { marketSender } from "../server/lib/brainCoachWhatsAppRoutes.js";
import { spokenSession } from "../server/lib/brainCoach/spokenCalls.mjs";
import { brainWhatsAppFeedback, brainWhatsAppResults, confirmBrain, finishBrain, inboundBrain, playBrain, previewBrain, readBrainReport, recordBrainStep, runBrain } from "../server/routes/publicBrain.mjs";
import { scheduledMark, scheduledPlayPurpose, scheduledReportPurpose } from "../server/lib/brainCoach/scheduledBrainPlay.mjs";
import { pinnedVoicePractice, voiceFeedback } from "../server/lib/brainWhatsAppSchedule.mjs";

const { query, graph, fetchMock, optedOut } = vi.hoisted(() => ({
  query: vi.fn(),
  graph: vi.fn(),
  fetchMock: vi.fn(),
  optedOut: vi.fn(),
}));

vi.mock("../server/db.js", () => ({ pool: { query } }));
vi.mock("../server/routes/privateAppointment.js", () => ({ graph }));
vi.mock("../server/routes/vyvaHealthScheduledLive.js", () => ({
  liveScheduledRelayKey: () => "synthetic-relay-key",
  scheduledContactOptedOut: optedOut,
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
  optedOut.mockReset().mockResolvedValue(false);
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

// Mirror the ordered Brain Coach start conditions for offline payload checks.
// Missing flags must keep falling through to the shared agent's B2B client tools.
function brainRoute({ scheduled_whatsapp: channel, session_mode: mode }: Record<string, unknown>) {
  if (channel === "true" && (mode === "voice" || mode === "dual")) return "b2c_whatsapp_node";
  if (channel === "false" && (mode === "voice" || mode === "touch" || mode === "dual")) return "b2c_node";
  return "b2b_node";
}

describe("scheduled agent", () => {
  it("keeps unmarked in-app sessions on the B2B route", () => {
    expect(brainRoute({})).toBe("b2b_node");
    expect(brainRoute({ session_mode: "voice" })).toBe("b2b_node");
    expect(brainRoute({ scheduled_whatsapp: "false", session_mode: "none" })).toBe("b2b_node");
  });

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

  it.each(["Anne-Marie", ""])("dispatch sends session-seeded exercises and the correct phone greeting for %j", async (firstName) => {
    const f = scheduleFixture();
    f.setActive({ ...f.initial, ...(firstName ? { sealedFirstName: protect(key, firstName) } : {}) });
    const base = "https://api.elevenlabs.io/v1/convai/";
    let payload!: { agent_id: string; conversation_initiation_client_data: { dynamic_variables: Record<string, string>; conversation_config_override: { agent: { first_message?: string } } } };
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === base + "phone-numbers") return Response.json([
        { phone_number_id: f.route.line, phone_number: "+" + f.route.digits, supports_outbound: true, provider: "sip_trunk",
          outbound_trunk: { username: "fixture-trunk", address: "sip.example.test", has_auth_credentials: true } },
        { phone_number: "+34000004672", outbound_trunk: { username: "fixture-protected" } },
      ]);
      if (url === base + "agents/" + scheduleAgent) return Response.json({ agent_id: scheduleAgent,
        platform_settings: { overrides: { conversation_config_override: { agent: { language: true, first_message: true } } } },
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
    const variables = payload.conversation_initiation_client_data.dynamic_variables;
    expect(variables).toMatchObject({ scheduled_whatsapp: "false", session_mode: "voice" });
    expect(brainRoute(variables)).toBe("b2c_node");
    expect(payload.conversation_initiation_client_data.dynamic_variables.first_name).toBe(firstName);
    const greeting = payload.conversation_initiation_client_data.conversation_config_override.agent.first_message;
    if (firstName) expect(greeting).toMatch(/^Hello Anne-Marie\. I'm your VYVA Brain Coach/);
    else expect(greeting).toBeUndefined();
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
    for (const variables of calls) expect(brainRoute(variables)).toBe("b2c_node");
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

const assetFixtures = ["face_name_match", "category_sort"].flatMap(activity_key =>
  Array.from({ length: 32 }, (_, index) => ({ id: activity_key + "-" + index, activity_key,
    kind: activity_key === "face_name_match" ? "persona" : "card",
    labels: { name_en: "Test " + index }, attributes: { color: "red", shape: "circle", size: "small" } })));
const pools = Object.fromEntries(["face_name_match", "category_sort"].map(activity =>
  [activity, assetFixtures.filter(asset => asset.activity_key === activity).map(asset => asset.id)]));

describe("scheduled touch scoring", () => {
  it("returns unscored when a valid trace cannot be scored because regeneration fails", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const activity = "face_name_match", level = 4;
    expect(scheduledMark({ session, language: "en", assets: [] }, { activity, level, spoken: false },
      { skipped: false, raw: { picks: [] } })).toEqual({ activity, level, status: "unscored" });
    expect(warn.mock.calls).toEqual([["brain_scheduled_step_scoring_failed", activity]]);
  });

  it.each(locales.flatMap(locale => touchKeys.map(activity => [locale, activity] as const)))(
    "regenerates and scores a correct %s %s trace despite a conflicting browser score", (locale, activity) => {
      const language = locale.slice(0, 2), level = 4;
      const session = Array.from({ length: 40 }, (_, index) => "scheduled-fixture-" + index)
        .find(seed => generate(activity, level, locale, seed, pools))!;
      const { payload } = generate(activity, level, locale, session, pools);
      const traces = {
        face_name_match: () => ({ picks: payload.persona_ids.map((id: string) => ({
          prompt_name: assetFixtures.find(asset => asset.id === id)!.labels.name_en, chosen_persona_id: id })) }),
        remember_later: () => ({ ongoing_taps: payload.filler_stream.flatMap((item: { matches_rule: boolean }, index: number) =>
          item.matches_rule ? [index] : []),
          intention_fires: payload.intentions.map((item: { cue_position_index: number }, index: number) =>
            ({ intention_index: index, at_filler_index: item.cue_position_index })) }),
        memory_match: () => ({ reveals: payload.pair_items.flatMap((item: { id: string }) => [item.id, item.id]) }),
        word_recall: () => ({ selected_words: payload.words }),
        sequence_memory: () => ({ taps: [...payload.sequence].reverse() }),
        dual_task_walk: () => ({ serial_answers: payload.expected_answers, match_taps: payload.match_indices }),
        listen_closely: () => ({ taps_ms: payload.target_event_times }),
        number_trails: () => ({ taps: payload.nodes.map((_: unknown, index: number) => index) }),
        category_sort: () => {
          const answers = payload.rules.flatMap((rule: { rule: "color" | "shape" | "size"; switch_after: number }) =>
            Array(rule.switch_after).fill(({ color: "red", shape: "circle", size: "small" })[rule.rule]));
          return { choices: payload.card_ids.map((card_id: string, index: number) => ({ card_id, chosen_category: answers[index] })) };
        },
      };
      const raw = traces[activity as keyof typeof traces]();
      const play = { session, language, assets: assetFixtures };
      const step = { activity, level, spoken: false };
      expect(scheduledMark(play, step, { skipped: false, raw: { ...raw, correct: 0, score: 0 } })).toEqual(
        { activity, level, status: "scored", correct: 100, possible: 100 });
      expect(scheduledMark(play, step, { skipped: false, raw: { correct: 100 } })).toBeUndefined();
    },
  );
});

function response() {
  const res = { set: vi.fn(), json: vi.fn(), sendStatus: vi.fn() };
  return res;
}
const demoTicket = "bc0311ff22aa" + "0".repeat(52);
function playFixture(language = "en", channel = "whatsapp", mode = "touch", unscorable = false) {
  const route = routeFor(phone, { ...process.env, PRIVATE_CHECKIN_MARKET: "ES" }, [marketSender("ES")!])!;
  const scheduleId = owner(key, phone).id, playId = "fixture-play";
  const active = { session, language, channel, mode, sender: route.phoneId, confirmed: now - 60_000,
    occurrence: now, expires: now + 3600000, number: protect(key, phone),
    ticket: hash(demoTicket) as string | null, games: mode === "voice" ? ["opposites"] :
      [unscorable ? "face_name_match" : "sequence_memory", "word_recall"],
    voiceLevel: mode === "voice" ? 4 : null, touchLevel: mode === "voice" ? null : 4 };
  let schedule: { active: typeof active | null } = { active };
  let play: { expires: number; marks: Record<string, unknown>[] } | undefined;
  let playHash: string | undefined;
  const reports = new Map<string, { expires: number }>();
  query.mockImplementation(async (sql: string, args: unknown[]) => {
    if (sql.startsWith("select id,metadata") && sql.includes("metadata->'active'->>'ticket'")) {
      return { rows: schedule.active && schedule.active.ticket === args[1] && schedule.active.expires > Number(args[2])
        ? [{ id: scheduleId, metadata: schedule }] : [] };
    }
    if (sql.startsWith("select id,to_jsonb(a)")) return { rows: unscorable
      ? assetFixtures.filter(asset => asset.activity_key === "face_name_match").map(asset => ({ ...asset, labels: {} })) : [] };
    if (sql.startsWith("with claimed")) {
      if (!schedule.active || schedule.active.ticket !== args[3] || schedule.active.expires <= Number(args[4])) return { rows: [] };
      const comparable = (value: typeof schedule) => JSON.stringify(value, (name, field) =>
        name === "whatsAppVoice" ? undefined : field);
      if (comparable(schedule) !== comparable(JSON.parse(args[2] as string))) return { rows: [] };
      schedule = { active: { ...schedule.active, ticket: null } };
      playHash = args[5] as string;
      play = JSON.parse(args[7] as string);
      return { rows: [{ id: playId }] };
    }
    if (sql.startsWith("select id,metadata") && args[0] === scheduledPlayPurpose)
      return { rows: play && playHash === args[1] && play.expires > Number(args[2]) ? [{ id: playId, metadata: play }] : [] };
    if (sql.startsWith("update communications_log set metadata") && args[1] === scheduledPlayPurpose) {
      if (JSON.stringify(play) !== args[2]) return { rows: [] };
      play = JSON.parse(args[3] as string);
      return { rows: [{ id: playId }] };
    }
    if (sql.startsWith("select metadata") && args[0] === scheduleId) return { rows: [{ metadata: schedule }] };
    if (sql.startsWith("insert into communications_log") && args[1] === scheduledReportPurpose) {
      reports.set(args[0] as string, JSON.parse(args[2] as string));
      return { rows: [] };
    }
    if (sql.startsWith("select metadata") && args[0] === scheduledReportPurpose) {
      const metadata = reports.get(args[1] as string);
      return { rows: metadata && metadata.expires > Number(args[2]) ? [{ metadata }] : [] };
    }
    throw Error("Unexpected fake database operation");
  });
  const locale = locales.find(value => value.startsWith(language + "-"))!;
  function approve(approved = true, failedSend = false, missing = false) {
    graph.mockImplementation(async (_context: unknown, path: string) => {
      if (path === route.phoneId + "/messages") {
        if (failedSend) throw Error("Fake provider failure");
        return { messages: [{ id: "wamid.fake" }] };
      }
      if (!path.startsWith(route.accountId + "/message_templates?")) throw Error("Wrong sender");
      if (missing) return { data: [] };
      return { data: [{ name: "vyva_brain_coach_progress_v2", status: approved ? "APPROVED" : "PENDING",
        category: "UTILITY", language: ({ en: "en_GB", pt: "pt_PT" } as Record<string, string>)[language] ?? language,
        components: [{ type: "BUTTONS", buttons: [{ type: "URL",
          url: "https://console.vyva.life/member/brain-coach/report#{{1}}" }] }] }] };
    });
  }
  async function start() {
    const res = response();
    await playBrain({ body: { ticket: demoTicket } }, res);
    expect(res.sendStatus).not.toHaveBeenCalled();
    const { playToken } = res.json.mock.calls[0][0];
    expect(playHash).toBe(hash(playToken));
    expect(JSON.stringify(play)).not.toContain(playToken);
    return playToken;
  }
  async function record(playToken: string, index: number, skipped: boolean, raw?: unknown) {
    const res = response();
    await recordBrainStep({ body: { playToken, index, skipped, raw } }, res);
    return res;
  }
  return { approve, start, record, reports, stop: () => { schedule = { active: null }; },
    plays: () => play, sends: () => graph.mock.calls.filter(call => call[1] === route.phoneId + "/messages"),
    raw: { taps: [...generate("sequence_memory", 4, locale, session).payload.sequence].reverse() } };
}

describe("demo Brain Coach scheduled reports", () => {
  it.each(["en", "es", "de", "fr", "pt"])("previews, scores, and sends one approved report in %s", async language => {
    const f = playFixture(language, language === "en" ? "phone" : "whatsapp");
    f.approve();
    const preview = response();
    await previewBrain({ body: { ticket: demoTicket } }, preview);
    const p = preview.json.mock.calls[0][0];
    expect(p).toMatchObject({ language, date: new Date(now).toISOString(), estimatedMinutes: 6 });
    expect(Object.keys(p).sort()).toEqual(["activities", "date", "estimatedMinutes", "language"]);
    expect(f.plays()).toBeUndefined();
    const access = await f.start();
    expect((await f.record(access, 1, true)).sendStatus).toHaveBeenCalledWith(409);
    expect((await f.record(access, 0, false, { score: 100 })).sendStatus).toHaveBeenCalledWith(422);
    expect((await f.record(access, 0, false, f.raw)).json).toHaveBeenCalledWith({ marks: [
      { activity: "sequence_memory", level: 4, status: "scored", correct: 100, possible: 100 },
    ] });
    expect((await f.record(access, 0, false, { taps: [] })).json.mock.calls[0][0].marks[0].correct).toBe(100);
    expect(JSON.stringify(f.plays())).not.toContain(JSON.stringify(f.raw));
    const [finish, repeat] = await Promise.all([f.record(access, 1, true), f.record(access, 1, true)]);
    expect(finish.json.mock.calls[0][0]).toEqual(repeat.json.mock.calls[0][0]);
    expect(finish.json.mock.calls[0][0].marks[1]).toMatchObject({ status: "skipped" });
    expect(f.sends()).toHaveLength(1);
    const sent = f.sends()[0][2], token = sent.template.components[1].parameters[0].text;
    expect(sent.to).toBe(phone.slice(1));
    expect(sent.template.components[0].parameters[0].text).toBe("1");
    expect(token).toMatch(/^bc0411ee33bb[a-f0-9]{52}$/);
    expect(f.reports.has(hash(token))).toBe(true);
    expect(f.reports.has(token)).toBe(false);
    const report = response();
    await readBrainReport({ body: { token } }, report);
    expect(report.json).toHaveBeenCalledWith({ language, date: new Date(now).toISOString(),
      rows: [{ activity: "sequence_memory", level: 4, correct: 100, possible: 100 }] });
    const used = response();
    await previewBrain({ body: { ticket: demoTicket } }, used);
    expect(used.sendStatus).toHaveBeenCalledWith(410);
    vi.mocked(Date.now).mockReturnValue(now + 31 * 86400000);
    for (const candidate of [token, "bc0411ee33bb" + "0".repeat(52)]) {
      const unavailable = response();
      await readBrainReport({ body: { token: candidate } }, unavailable);
      expect(unavailable.sendStatus).toHaveBeenCalledWith(404);
    }
  });

  it("rejects malformed traces and advances when a well-formed trace cannot be scored", async () => {
    const f = playFixture("en", "whatsapp", "touch", true);
    const access = await f.start();
    expect((await f.record(access, 0, false, { picks: [null] })).sendStatus).toHaveBeenCalledWith(422);
    expect(f.plays()?.marks).toEqual([]);
    const unscored = { activity: "face_name_match", level: 4, status: "unscored" };
    expect((await f.record(access, 0, false, { picks: [{ prompt_name: "Fixture", chosen_persona_id: "face_name_match-0" }] }))
      .json).toHaveBeenCalledWith({ marks: [unscored] });
    expect((await f.record(access, 1, true)).json).toHaveBeenCalledWith({ marks: [unscored,
      { activity: "word_recall", level: 4, status: "skipped" }] });
    expect(f.sends()).toHaveLength(0);
  });

  it.each(["STOP BRAIN", "STOP VYVA", "unapproved template", "missing template", "provider failure", "all skipped"])(
    "preserves the recap when %s prevents delivery", async reason => {
      const f = playFixture();
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      f.approve(reason !== "unapproved template", reason === "provider failure", reason === "missing template");
      const access = await f.start();
      await f.record(access, 0, reason === "all skipped", f.raw);
      if (reason === "STOP BRAIN") f.stop();
      if (reason === "STOP VYVA") optedOut.mockResolvedValue(true);
      const finished = await f.record(access, 1, true);
      expect(finished.json.mock.calls[0][0].marks).toHaveLength(2);
      await f.record(access, 1, true);
      expect(f.sends()).toHaveLength(reason === "provider failure" ? 1 : 0);
      if (reason === "unapproved template" || reason === "missing template") {
        expect(warn.mock.calls).toEqual([["brain_scheduled_report_template_unavailable", "en", "ES"]]);
      }
    });

  it("expires unused links and never creates a play record for a voice-only phone call", async () => {
    const f = playFixture("en", "phone", "voice");
    const noScreen = response();
    await playBrain({ body: { ticket: demoTicket } }, noScreen);
    expect(noScreen.sendStatus).toHaveBeenCalledWith(410);
    playFixture();
    vi.mocked(Date.now).mockReturnValue(now + 3600000);
    const expired = response();
    await previewBrain({ body: { ticket: demoTicket } }, expired);
    expect(expired.sendStatus).toHaveBeenCalledWith(410);
    expect(f.sends()).toHaveLength(0);
  });
});

// The same demo form posts the plan to confirmBrain. Providers and storage below are synthetic.
it.each([
  ["ES", "voice", "vyva_b2c_brain_coach_voice_v1"],
  ["ES", "dual", "vyva_b2c_brain_coach_dual_v1"],
  ["FR", "voice", "vyva_b2c_brain_coach_voice_v1"],
  ["FR", "dual", "vyva_b2c_brain_coach_dual_v2"],
])("takes a %s demo %s booking through WhatsApp using %s", async (country, mode, reminder) => {
  const firstName = mode === "voice" ? "Éloïse" : "";
  const phone = country === "FR" ? "+33600000000" : "+34600000000";
  const agentId = "agent_fixturewa", version = "agtvrsn_fixturewa", branch = "agtbrch_fixturewa";
  const mediaKey = "k".repeat(48);
  let studioSession = "c1320fd8-4219-45b1-a6d1-20e5a80ac07f";
  vi.stubEnv("ELEVENLABS_BRAIN_SCHEDULE_AGENT_ID", agentId);
  vi.stubEnv("B2C_BRAIN_WHATSAPP_MEDIA_URL", "https://fixture.example/api/brain-coach-scheduled-media");
  vi.stubEnv("BC_STUDIO_SECRET", mediaKey);
  vi.stubEnv("VYVA_HEALTH_SCHEDULED_CALL_FORWARD_ENABLED", "1");
  if (country === "FR") {
    const accountId = "123456", phoneId = "654321";
    vi.stubEnv("BC_WHATSAPP_MARKETS", JSON.stringify({ FR: "fixture_fr" }));
    vi.stubEnv("BC_WHATSAPP_SENDERS", JSON.stringify({ fixture_fr: {
      accountId, phoneId, tokenEnv: "META_VYVA_FRANCE_ACCESS_TOKEN", appSecretEnv: "META_FR_APP_SECRET",
      verifyTokenEnv: "META_FR_VERIFY_TOKEN",
    } }));
    vi.stubEnv("PRIVATE_CHECKIN_FR_ENABLED", "1");
    vi.stubEnv("PRIVATE_CHECKIN_FR_ACCOUNT_ID", accountId);
    vi.stubEnv("PRIVATE_CHECKIN_FR_PHONE_ID", phoneId);
    vi.stubEnv("META_VYVA_FRANCE_ACCESS_TOKEN", "fixture-token");
    vi.stubEnv("META_FR_APP_SECRET", "fixture-secret");
  }
  const sender = marketSender(country)!;
  const route = routeFor(phone, { ...process.env, PRIVATE_CHECKIN_MARKET: country }, [sender])!;
  const id = owner(key, phone).id;
  type Meta = {
    pending?: Record<string, unknown> & { nonce?: string };
    active?: Record<string, unknown> & { whatsAppVoice?: { ticket: string; status: string;
      practice: { items: { id: string; key: { primary: string } }[] } | null } };
  };
  let metadata: Meta = {};
  const voiceReports = new Map<unknown, { rows: unknown[] }>();
  query.mockImplementation(async (sql: string, args: unknown[]) => {
    if (sql.startsWith("insert into communications_log") && args[2] === "vyva_demo_brain_dual_voice_v1") {
      expect(args[0]).toBe(metadata.active?.session);
      expect(args[1]).toBe(id);
      if (voiceReports.has(args[0])) return { rows: [] };
      voiceReports.set(args[0], JSON.parse(args[3] as string));
      return { rows: [] };
    }
    if (sql.startsWith("insert into communications_log")) {
      metadata = JSON.parse(args[3] as string);
      return { rows: [{ id }] };
    }
    if (sql.startsWith("update communications_log set metadata=jsonb_set")) {
      expect(args[3]).toBe(metadata.pending?.nonce);
      metadata.pending!.parent = args[2];
      return { rows: [{ id }] };
    }
    if (sql.startsWith("update communications_log set metadata=metadata-")) return { rows: [] };
    if (sql.startsWith("select id,metadata from communications_log")) {
      if (sql.includes("whatsAppVoice") && args[1] !== metadata.active?.whatsAppVoice?.ticket)
        return { rows: [] };
      return { rows: [{ id, metadata }] };
    }
    if (sql.startsWith("select metadata from communications_log")) return { rows: [{ metadata }] };
    if (sql.startsWith("update communications_log set metadata=$4::jsonb")) {
      expect(args.slice(0, 3)).toEqual([id, purpose, JSON.stringify(metadata)]);
      metadata = JSON.parse(args[3] as string);
      return { rows: [{ id }] };
    }
    throw new Error("Unexpected query");
  });
  type Message = { template?: { name: string; components: { sub_type: string; parameters: { payload?: string }[] }[] }; action?: string };
  const actions: string[] = [];
  const invites: Message[] = [];
  graph.mockImplementation(async (_context, path: string, body?: Message) => {
    if (path.endsWith("/settings")) return { calling: { status: "ENABLED", call_icon_visibility: "DISABLE_ALL" } };
    if (path.includes("message_templates")) {
      const name = new URL("https://fixture.example/" + path).searchParams.get("name");
      if (name !== "vyva_weekly_confirm_v1" && name !== reminder) return { data: [] };
      const buttons = name === "vyva_weekly_confirm_v1"
        ? [{ type: "QUICK_REPLY", text: "Confirm" }, { type: "QUICK_REPLY", text: "Cancel" }]
        : [...(mode === "dual" ? [{ type: "URL", url: "https://v2.vyva.life/brain-coach/scheduled#{{1}}" }] : []), { type: "VOICE_CALL" }];
      return { data: [{ name, status: "APPROVED", category: "UTILITY", language: name === "vyva_weekly_confirm_v1" ? "en" : "en_GB",
        components: [{ type: "BUTTONS", buttons }] }] };
    }
    if (path.endsWith("/messages") && body) {
      if (body.template) invites.push(body);
      return { messages: [{ id: "wamid.fixture" + invites.length }] };
    }
    if (path.endsWith("/calls") && body?.action) {
      actions.push(body.action);
      return { success: true };
    }
    throw new Error("Unexpected Graph operation");
  });
  const gatewayPath = process.env.B2C_WHATSAPP_GATEWAY_TEST_MODULE;
  const gateway = gatewayPath
    ? await createRequire(import.meta.url)("./brain-whatsapp-relay-fixture.mjs").mockedScheduledGateway(gatewayPath)
    : null;
  if (gateway) {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("BC_UDP_READY", "true");
    vi.stubEnv("BC_MEDIA_IP", "203.0.113.7");
    vi.stubEnv("BC_MEDIA_PORT_MIN", "41000");
    vi.stubEnv("BC_MEDIA_PORT_MAX", "41031");
  }
  type Practice = { items: { id: string; activity: string; prompt: string; questions: string[] }[]; language: string };
  let handoff!: { b2cPublicBooking: boolean; b2cSessionMode: string; occurrence: string; practice: Practice; practiceHash: string };
  fetchMock.mockImplementation(async (url: string | URL, init?: RequestInit) => {
    const endpoint = String(url);
    if (endpoint.endsWith("agents/" + agentId)) return Response.json({
      agent_id: agentId, version_id: version, branch_id: branch, main_branch_id: branch,
      conversation_config: { agent: { dynamic_variables: { dynamic_variable_placeholders: {
        scheduled_whatsapp: "false", session_mode: "none", voice_exercises: "none",
      } } } },
      workflow: { nodes: { start_node: { edge_order: ["to_b2c_whatsapp"] },
        b2c_whatsapp_node: { label: "B2C scheduled WhatsApp (exercise engine)" } },
        edges: { to_b2c_whatsapp: { target: "b2c_whatsapp_node" } } },
    });
    if (endpoint.includes("get-signed-url?")) return Response.json({
      signed_url: "wss://api.elevenlabs.io/v1/convai/conversation?fixture=true",
    });
    if (endpoint === "https://fixture.example/api/brain-coach-scheduled-media") {
      const raw = init?.body as string;
      expect((init?.headers as Record<string, string>)["x-vyva-call-signature"])
        .toBe("sha256=" + createHmac("sha256", mediaKey).update(raw).digest("hex"));
      handoff = JSON.parse(raw);
      expect(handoff.practiceHash).toBe(hash(JSON.stringify(handoff.practice)));
      if (gateway) {
        try {
          const result = await gateway.negotiate(raw, (init?.headers as Record<string, string>)["x-vyva-call-signature"]);
          const data = await result.clone().json();
          studioSession = data.sessionId;
          return result;
        } finally { gateway.stop(); }
      }
      return Response.json({ contract:"scheduled-brain-coach-v1", b2cSessionMode:mode,
        b2cPublicBooking:true, sessionId:studioSession, practiceHash:handoff.practiceHash, answer:"v=0 synthetic",
        voiceProvider:{agentId,versionId:version} });
    }
    throw new Error("Unexpected provider operation");
  });
  const reply = () => {
    const res = { set: vi.fn(), status: vi.fn(), sendStatus: vi.fn(), json: vi.fn() };
    res.status.mockReturnValue(res);
    return res;
  };
  const request = reply();
  const elements: { tag: string; onclick?: () => Promise<void> }[] = [];
  const createElement = (tag: string) => {
    const node = { tag, append() {}, setAttribute() {}, querySelectorAll: () => [],
      replaceChildren() {}, contains: () => true, focus() {} };
    elements.push(node);
    return node;
  };
  const page = readFileSync(new URL("../sites/vyva-demo/public-checkin.js", import.meta.url), "utf8");
  vm.runInNewContext(page + ';checkinInvite.render(document.createElement("section"))', {
    topicsChosen:new Set([1]), location:{hash:""}, AbortSignal, document:{createElement},
    personal:{forCheckin:()=>({})}, contacts:{phone:()=>phone,firstName:()=>firstName,language:()=>"en",availability:()=>""},
    brain:{done:true,settings:()=>({mode:mode==="dual"?"duo":"voix",canal:"whatsapp",jours:"3",
      heure:"12:01",debut:"2027-03-24",fin:"sans_fin",niveau_voix:3,niveau_ecran:mode==="dual"?2:null,
      jeux:["opposites","immediate_story_recall",...(mode==="dual"?["number_trails"]:[])]})},
    fetch:async (url:string, init:RequestInit) => {
      expect(url).toBe("https://v2.vyva.life/api/public/brain/confirm");
      await confirmBrain({ get: () => "https://vyva-demo.mokadigital.chatgpt.site", is: () => true,
        body: JSON.parse(init.body as string) },request);
      return Response.json({status:"pending"},{status:202});
    },
  });
  await elements.find(node=>node.tag==="button")!.onclick!();
  expect(request.sendStatus.mock.calls).toEqual([]);
  expect(request.status).toHaveBeenCalledWith(202);
  const event = (field: string, value: Record<string, unknown>) => ({
    object:"whatsapp_business_account",entry:[{id:route.accountId,changes:[{field,
      value:{metadata:{phone_number_id:route.phoneId},...value}}]}],
  });
  const payload = invites[0].template!.components[1].parameters[0].payload;
  await inboundBrain(event("messages", { messages: [{ type:"button", id:"wamid.in",
    from:phone.slice(1), timestamp:String(now/1000), context:{id:"wamid.fixture1"}, button:{payload} }] }),
    "fixture-secret", new Set());
  expect(metadata.active?.whatsappVoiceCall).toBe(true);
  expect(metadata.active?.firstName).toBeUndefined();
  if (firstName) expect(JSON.stringify(metadata)).not.toContain(firstName);
  vi.spyOn(Date, "now").mockReturnValue(now + 60000);
  await runBrain();
  expect(invites[1].template!.name).toBe(reminder);
  const buttons = invites[1].template!.components;
  expect(buttons.map(b => b.sub_type)).toEqual(mode==="dual"?["url","voice_call"]:["voice_call"]);
  const ticket = buttons.at(-1)!.parameters[1].payload!;
  expect(ticket).toMatch(/^bc2_[a-f0-9]{64}$/);
  expect(metadata.active?.whatsAppVoice?.ticket).toBe(hash(ticket));
  expect(JSON.stringify(metadata)).not.toContain(ticket);
  const call = { id:"wacid.fixture", from:phone.slice(1), event:"connect", direction:"USER_INITIATED",
    timestamp:String((now+60000)/1000), cta_payload:ticket, session:{sdp_type:"offer",sdp:"v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=rtpmap:111 opus/48000/2\r\n"} };
  await forwardScheduledCallingOffers(event("calls",{calls:[{...call,from:phone.slice(1, -1) + "1"}]}), "fixture-secret");
  expect(actions).toEqual([]);
  await forwardScheduledCallingOffers(event("calls",{calls:[call]}), "fixture-secret");
  await forwardScheduledCallingOffers(event("calls",{calls:[call]}), "fixture-secret");
  expect(actions).toEqual(["pre_accept","accept"]);
  expect(handoff).toMatchObject({ b2cPublicBooking:true, b2cSessionMode:mode, occurrence:hash(ticket), greetingName:firstName });
  expect(handoff).not.toHaveProperty("scheduled_whatsapp");
  expect(brainRoute({ scheduled_whatsapp: String(handoff.b2cPublicBooking), session_mode: handoff.b2cSessionMode }))
    .toBe("b2c_whatsapp_node");
  const { items } = handoff.practice;
  expect(items.length).toBeGreaterThan(2);
  expect(items.length).toBeLessThanOrEqual(50);
  expect(new Set(items.map(item => item.id)).size).toBe(items.length);
  expect(items.every(item => Object.keys(item).sort().join() === "activity,id,options,prompt,questions")).toBe(true);
  expect(items.some(item => item.activity === "immediate_story_recall" && item.questions.length > 0)).toBe(true);
  expect(items.map(item => item.prompt)).toEqual(spokenSession(
    { games: ["opposites", "immediate_story_recall"], language: "en", voiceLevel: 3 },
    String(metadata.active?.session), undefined, false, 50,
  ).items.map(item => item.prompt));

  if (gateway) {
    const [opening] = gateway.messages();
    const variables = opening.dynamic_variables;
    expect(variables.scheduled_whatsapp).toBe("true");
    expect(brainRoute(variables)).toBe("b2c_whatsapp_node");
    expect(variables.session_mode).toBe(mode);
    expect(variables.first_name).toBe(firstName);
    expect(JSON.parse(variables.voice_exercises)).toEqual(handoff.practice.items.map(item =>
      ({say:item.prompt,...(item.questions.length?{ask:item.questions.map(question=>({question}))}:{})})));
  }

  const signedEvent = (kind: string, data: Record<string, unknown>) => {
    const body = Buffer.from(JSON.stringify({ occurrence:hash(ticket), sessionId:studioSession,
      issued:Date.now(), ...data }));
    return { body, get: () => createHmac("sha256",mediaKey).update(kind+"-v1:").update(body).digest("hex") };
  };
  const response = reply();
  const item = metadata.active!.whatsAppVoice!.practice!.items[0];
  const answer = signedEvent("feedback",{itemId:item.id,questionIndex:0,answer:item.key.primary});
  await brainWhatsAppFeedback({...answer,get:()=> "0".repeat(64)}, response);
  expect(response.sendStatus).toHaveBeenCalledWith(401);
  await brainWhatsAppFeedback(answer, response);
  expect(response.json).toHaveBeenCalledWith({feedback:"correct"});
  const result = signedEvent("result", { voiceScores: [{ id: item.id, correct: 1, possible: 1 }] });
  const finished = reply();
  await brainWhatsAppResults(result, finished);
  await brainWhatsAppResults(result, finished);
  expect(finished.sendStatus.mock.calls).toEqual([[204], [204]]);
  expect(voiceReports.size).toBe(mode === "dual" ? 1 : 0);
  if (mode === "dual") {
    expect(voiceReports.get(metadata.active?.session)?.rows).toEqual([
      { activity: handoff.practice.items.find(candidate => candidate.id === item.id)?.activity, level: 3, correct: 1, possible: 1 },
    ]);
  }
  expect(actions).toEqual(["pre_accept","accept","terminate"]);
  expect(metadata.active?.whatsAppVoice).toMatchObject({status:"finished",practice:null});
});

it.each([
  ["en", "cat", "the cat"], ["es", "gato", "el gato"], ["de", "Katze", "die Katze"],
  ["fr", "abeille", "l’abeille"], ["pt", "gato", "o gato"],
])("accepts a single leading article in %s without broadening the answer match", async (language, noun, answer) => {
  const practice = pinnedVoicePractice({ language, voiceLevel: 1 }, [
    { id: "fixture:1", activity: "spoken_riddles", prompt: "Fixture", key: { accept: [noun] } },
  ]);
  const score = () => Promise.reject(new Error("Unexpected numeric scoring"));
  const feedback = (text: string) => voiceFeedback(practice, { itemId: "fixture:1", questionIndex: 0, answer: text }, score);
  expect(await feedback(answer)).toEqual({ feedback: "correct" });
  expect(await feedback(`${answer} extra`)).toEqual({ feedback: "unclear" });
});

it.each([
  ["en", "zero one two three four five six seven eight nine"],
  ["es", "cero uno dos tres cuatro cinco seis siete ocho nueve"],
  ["de", "null eins zwei drei vier fünf sechs sieben acht neun"],
  ["fr", "zéro un deux trois quatre cinq six sept huit neuf"],
  ["pt", "zero um dois três quatro cinco seis sete oito nove"],
])("scores spoken Reverse Digits in %s at each level", async (language, vocabulary) => {
  const digitNames = vocabulary.split(" ");
  for (const voiceLevel of [1, 2, 3, 4, 5]) {
    const plan = { games: ["reverse_digits"], language, voiceLevel };
    const practice = pinnedVoicePractice(plan, spokenSession(plan, session, undefined).items);
    const item = practice.items[0];
    const sequence: string[] = item.key.sequence;
    const spoken = sequence.map(digit => digitNames[Number(digit)]);
    const feedback = (answer: string) => voiceFeedback(practice, { itemId: item.id, questionIndex: 0, answer },
      () => Promise.reject(new Error("Unexpected numeric scoring")));
    expect(await feedback(spoken.join(", "))).toEqual({ feedback: "correct" });
    expect(await feedback(spoken.join(" ").normalize("NFD").replace(/\p{M}/gu, ""))).toEqual({ feedback: "correct" });
    expect(await feedback([sequence[0], ...spoken.slice(1)].join(" "))).toEqual({ feedback: "correct" });
    expect(await feedback(sequence.join(""))).toEqual({ feedback: "correct" });
    expect(await feedback([...spoken].reverse().join(" "))).toEqual({ feedback: "incorrect", reviewAnswer: sequence.join(" ") });
    expect(await feedback(spoken.join(" ") + " ? xyz")).toEqual({ feedback: "unclear" });
  }
});

it("keeps every configured game represented when the relay caps the session at 50 items", () => {
  const p = { games: [...voiceKeys], language: "en", voiceLevel: 3 };
  const full = spokenSession(p, session, undefined);
  const capped = spokenSession(p, session, undefined, false, 50);
  expect(capped.items).toHaveLength(Math.min(50, full.items.length));
  expect(capped.ready).toEqual(full.ready);
  expect(new Set(capped.items.map(item => item.id)).size).toBe(capped.items.length);
  expect(Object.values(capped.heard.picked).join("")).toHaveLength(capped.items.length * 6);
});
