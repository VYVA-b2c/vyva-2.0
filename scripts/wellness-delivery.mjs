// Run in a separate Node 24 process with @electric-sql/pglite installed.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { PGlite } from "@electric-sql/pglite";
import { hash } from "../server/lib/privateAppointment.mjs";
import { subject } from "../server/lib/consumerTrial.mjs";
import { protect } from "../server/lib/publicCheckin.mjs";
import {
  wellnessAgent,
  branch,
  store,
  wellnessPlan,
} from "../server/lib/wellnessSchedule.mjs";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
const db = new PGlite();
await db.exec(
  "create temporary table communications_log(id uuid primary key, channel text, recipient text, purpose text, status text, metadata jsonb)",
);
const key = "a".repeat(64),
  phone = "+34600000000",
  route = { phoneId: "sender", line: "line", digits: "34800000000" },
  c = { key, route };
let now = Date.parse("2029-01-03T11:00Z");
Date.now = () => now;
const log = [];
globalThis.fetch = async () => {
  throw Error("Network prohibited");
};
const mocks = {
  "../db.js": { pool: db },
  "./vyvaHealthScheduledLive.js": {
    liveScheduledRelayKey: () => true,
    scheduledContactOptedOut: async () => false,
  },
  "../lib/brainCoachWhatsAppRoutes.js": {
    marketSender: () => null,
    registeredSenders: () => [],
  },
  "../lib/vyvaHealthInbound.js": { healthInboundMessages: (p) => p, healthDeliveryStatuses: () => [] },
  "../lib/contactPolicyStore.js": {
    getContactPolicyForDeployment: async () => ({}),
  },
  "../lib/outboundDecision.js": {
    outboundDecision: () => ({ decided_channel: "voice_outbound" }),
  },
  "./privateAppointment.js": {
    graph: async () => {
      throw Error("Unexpected graph request");
    },
  },
  "../lib/brainCoach/publicPayload.js": { redactPayload: () => {} },
};
globalThis.fixture = mocks;
registerHooks({
  resolve(s, ctx, next) {
    if (Object.hasOwn(mocks, s)) {
      const code =
        "export const {" +
        Object.keys(mocks[s]).join(",") +
        "}=globalThis.fixture[" +
        JSON.stringify(s) +
        "]";
      return {
        shortCircuit: true,
        url: "data:text/javascript," + encodeURIComponent(code),
      };
    }
    return next(s, ctx);
  },
});
const common = await import("../server/routes/publicBrain.mjs");
const send = async (_, body) => {
  log.push(body);
  return "wamid." + log.length;
};
const buttons = [
  { type: "URL", url: "https://v2.vyva.life/wellness/scheduled#{{1}}" },
];
mocks["./publicBrain.mjs"] = {
  ...Object.fromEntries(
    ["runSchedule", "updateCall"].map((k) => [k, common[k]]),
  ),
  key: () => key,
  forPhone: () => c,
  send,
  canDeliver: async () => true,
  templates: async (_, name) => [
    {
      name,
      status: "APPROVED",
      category: "UTILITY",
      language: "fr",
      components: [{ type: "BUTTONS", buttons }],
    },
  ],
  voice: async (path, body) => {
    assert.equal(path, "sip-trunk/outbound-call");
    log.push(body);
    return { success: true, conversation_id: "conv" + log.length };
  },
  inboundSchedule: async (m, s, h, fn) => fn(db, key, route, m, async () => {}),
  confirmSchedule: async (req, res, parse, eligible, request) => {
    const p = parse(req.body);
    assert(p);
    assert(await eligible(c, phone, p, true));
    assert(await request(db, key, route, phone, p, (b) => send(c, b)));
  },
};
Object.assign(process.env, {
  VERCEL_ENV: "production",
  B2C_CHECKIN_SCHEDULE_KEY: key,
  WELLNESS_SCHEDULE_ENABLED: "true",
  ELEVENLABS_WELLNESS_SESSION_AGENT_ID: wellnessAgent,
  ELEVENLABS_WELLNESS_SESSION_BRANCH_ID: branch,
  ELEVENLABS_BRAIN_COACH_AGENT_ID: "brain",
  META_VYVA_HEALTH_SEND_ENABLED: "1",
});
const api = await import("../server/routes/publicWellness.mjs");
const id = store.owner(key, phone).id;
const active = async () => (await store.read(db, id))?.active;
const wizard = await readFile(
  new URL("../sites/vyva-demo/public-checkin.js", import.meta.url),
  "utf8",
);
for (const mode of ["voix", "ecran", "duo"])
  for (const canal of ["appel", "whatsapp"]) {
    now = Date.parse("2029-01-03T11:00Z");
    log.length = 0;
    await db.query("delete from pg_temp.communications_log");
    const w = {
      mode,
      canal,
      position: "mixte",
      rythme: "doux",
      duree: "20",
      jours: "13",
      debut: "2029-01-03",
      fin: "sans_fin",
      heure: "12:02",
      jeux:
        mode === "voix"
          ? ["garden"]
          : mode === "ecran"
            ? ["tai-chi"]
            : ["garden", "tai-chi"],
      ...(canal === "appel" ? { tentatives: "2", delai: "10" } : {}),
    };
    const nodes = [];
    const createElement = (tag) => {
      const el = {
        tag,
        append() {},
        setAttribute() {},
        querySelectorAll: () => [],
        replaceChildren() {},
        contains: () => true,
        focus() {},
      };
      nodes.push(el);
      return el;
    };
    let submitted;
    vm.runInNewContext(
      wizard + ';checkinInvite.render(document.createElement("section"))',
      {
        document: { createElement },
        location: { hash: "" },
        AbortSignal,
        topicsChosen: new Set([5]),
        wellnessScheduling: true,
        wellness: { settings: () => w, done: true },
        personal: { forCheckin: () => ({}) },
        contacts: {
          language: () => "fr",
          phone: () => phone,
          availability: () => "",
        },
        practice: { links() {} },
        fetch: async (url, o) => {
          assert(url.endsWith("/wellness/confirm"));
          submitted = JSON.parse(o.body);
          return { status: 202, json: async () => ({ status: "pending" }) };
        },
      },
    );
    await nodes.find((n) => n.tag === "button").onclick();
    assert.deepEqual(submitted, { ...w, language: "fr", phone, consent: true });
    await api.confirmWellness({ body: submitted });
    assert(!(await active()));
    const button = (payload, replyTo) => ({
      type: "button",
      from: phone,
      receivedAt: new Date(now).toISOString(),
      payload,
      replyTo,
    });
    const yes = button(
      log[0].template.components[1].parameters[0].payload,
      "wamid.1",
    );
    await api.inboundWellness(yes);
    await api.inboundWellness(yes);
    now += 120000;
    await Promise.all([api.runWellness(), api.runWellness()]);
    assert.equal(log.length, 2);
    const p = await active();
    if (canal === "appel") {
      assert(log[1].agent_id);
      assert(!p.ticket);
      const event = {
        type: "post_call_transcription",
        data: {
          agent_id: wellnessAgent,
          conversation_id: p.conversation,
          status: "done",
          metadata: {
            phone_call: {
              direction: "outbound",
              agent_number: "+" + route.digits,
              external_number: phone,
            },
          },
          analysis: {
            data_collection_results: {
              wellness_outcome: { value: "completed" },
            },
          },
          conversation_initiation_client_data:
            log[1].conversation_initiation_client_data,
        },
      };
      now += 300000;
      await api.finishWellness({
        ...event,
        data: { ...event.data, conversation_id: "app" },
      });
      assert.equal(log.length, 2);
      await Promise.all([api.finishWellness(event), api.finishWellness(event)]);
      assert.equal(log.length, mode === "voix" ? 2 : 3);
    } else {
      assert(log[1].template);
      if (mode !== "ecran") {
        const tap = button(
          log[1].template.components[0].parameters[0].payload,
          "wamid.2",
        );
        await Promise.all([api.inboundWellness(tap), api.inboundWellness(tap)]);
        assert.equal(log.length, 3);
        assert(log[2].agent_id);
      }
    }
    if (mode !== "voix") {
      const ticket =
        log[canal === "appel" ? 2 : 1].template.components.at(-1).parameters[0]
          .text;
      const open = () =>
        api.playWellness(
          { body: { ticket } },
          { set() {}, sendStatus: (n) => n, json: (x) => x },
        );
      const value = await open();
      assert.deepEqual(Object.keys(value).sort(), [
        "duration_seconds",
        "exercises",
        "language",
        "pace",
        "position",
      ]);
      assert.equal(await open(), 410);
    }
  }
console.log("Wizard through six scheduled delivery paths passed");

await db.exec(`
  create schema vyva_private;
  create table vyva_private.consumer_trial (
    subject text primary key, ends_at timestamptz not null, seconds int not null,
    messages int not null default 0, claims jsonb not null default '{}'
  );
`);
process.env.B2C_TRIAL_KEY = "b".repeat(64);
const trial = subject(phone);
const protectedPhone = protect(key, phone);
let hasDurationOverride = true;
let providerLimit = 2400;
globalThis.fetch = async (url, options) => {
  assert.equal(url, "https://api.elevenlabs.io/v1/convai/agents/" + wellnessAgent + "?branch_id=" + branch);
  assert.equal(options.method, undefined);
  return {
    ok: true,
    json: async () => ({
      agent_id: wellnessAgent,
      branch_id: branch,
      conversation_config: { conversation: { max_duration_seconds: providerLimit } },
      platform_settings: { overrides: { conversation_config_override: {
        conversation: { max_duration_seconds: hasDurationOverride },
      } } },
    }),
  };
};
for (const canal of ["appel", "whatsapp"]) {
  for (const [secondsLeft, sessionSeconds, callSeconds, plannedMinutes = 20, defaultProviderLimit] of [
    [600, 240, 300],
    [300, 240, 300],
    [120, 60, 120],
    [30, null, null],
    [600, 150, 300, 5],
    [300, 120, undefined, 20, 180],
    [null, 600, undefined],
  ]) {
    hasDurationOverride = defaultProviderLimit === undefined;
    providerLimit = defaultProviderLimit ?? 2400;
    now = Date.parse("2029-01-03T11:02Z");
    log.length = 0;
    await db.exec("delete from pg_temp.communications_log; delete from vyva_private.consumer_trial");
    const plan = wellnessPlan({
      phone, consent: true, language: "fr", mode: "duo", canal,
      position: "mixte", rythme: "doux", duree: String(plannedMinutes), jours: "13",
      debut: "2029-01-03", fin: "sans_fin", heure: "12:02", jeux: ["garden", "tai-chi"],
      ...(canal === "appel" ? { tentatives: "1" } : {}),
    }, now - 120000);
    assert.ok(plan);
    if (secondsLeft !== null) {
      await db.query(
        "insert into vyva_private.consumer_trial(subject, ends_at, seconds) values ($1, clock_timestamp() + interval '1 hour', $2)",
        [trial, 600 - secondsLeft],
      );
    }
    const scheduled = { ...plan, due: now, sender: route.phoneId, line: route.line,
      number: protectedPhone, ...(secondsLeft !== null ? { trial } : {}) };
    await db.query(
      "insert into pg_temp.communications_log(id,purpose,metadata) values ($1,$2,$3)",
      [id, "vyva_b2c_wellness_weekly_v1", JSON.stringify({ active: scheduled })],
    );
    await api.runWellness();
    if (canal === "whatsapp") {
      const payload = log[0].template.components[0].parameters[0].payload;
      const tap = { type: "button", from: phone, replyTo: "wamid.1", payload,
        receivedAt: new Date(now).toISOString() };
      await Promise.all([api.inboundWellness(tap), api.inboundWellness(tap)]);
    }
    const calls = log.filter(entry => entry.agent_id === wellnessAgent);
    assert.equal(calls.length, sessionSeconds === null ? 0 : 1, canal + ": " + secondsLeft);
    if (calls.length) {
      const clientData = calls[0].conversation_initiation_client_data;
      assert.equal(clientData.dynamic_variables.duration_seconds, sessionSeconds);
      assert.equal(clientData.conversation_config_override.conversation?.max_duration_seconds, callSeconds);
    }
    if (secondsLeft !== null) {
      const { rows: [usage] } = await db.query("select seconds from vyva_private.consumer_trial");
      assert.equal(usage.seconds, 600 - secondsLeft + (callSeconds ?? defaultProviderLimit ?? 0));
    }
  }
}
await db.close();
console.log("Wellness trial limits passed for scheduled calls and WhatsApp callbacks");
