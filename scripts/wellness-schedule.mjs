import assert from "node:assert/strict";
import {
  wellnessPlan,
  branch,
  wellnessAgent,
  start,
  finish,
  offer,
  callBody,
  tapped,
  sessionData,
  store,
  approved,
  templateName,
  locale,
} from "../server/lib/wellnessSchedule.mjs";
import { hash } from "../server/lib/privateAppointment.mjs";
import {
  receiveBrain,
  owner,
  read,
  request,
} from "../server/lib/brainSchedule.mjs";
import { protect, receive } from "../server/lib/publicCheckin.mjs";
const now = Date.parse("2029-01-03T11:00Z"),
  phone = "+34600000000",
  route = { phoneId: "sender", line: "line", digits: "34800000000" },
  key = "7".repeat(64);
const raw = {
  phone,
  language: "fr",
  consent: true,
  mode: "duo",
  position: "mixte",
  jeux: ["garden", "tai-chi"],
  rythme: "doux",
  duree: "20",
  jours: "13",
  heure: "23:55",
  debut: "2029-01-03",
  fin: "sans_fin",
  canal: "appel",
  tentatives: "3",
  delai: "10",
};
const plan = (b) => wellnessPlan({ ...raw, ...b }, now);
const france = { ...route, country: "FR" };
const frenchPhone = "+33612345678";
const firstName = "Camille";
const personalised = plan({ phone: frenchPhone, firstName });
assert.equal(personalised.firstName, firstName);
assert.equal(plan({ firstName }).firstName, undefined);
assert.equal(plan({ phone: frenchPhone, firstName: "{{1}}" }).firstName, undefined);
const sealedFirstName = protect(key, firstName);
const locales = {
  en: ["Hello Camille.", "gentle movement", "varied exercises"],
  fr: ["Bonjour Camille.", "mouvements doux", "exercices variés"],
  es: ["Hola Camille.", "movimientos suaves", "ejercicios variados"],
  de: ["Hallo Camille.", "sanfte Bewegung", "abwechslungsreiche Übungen"],
  pt: ["Olá Camille.", "movimentos suaves", "exercícios variados"],
};
for (const [language, [greeting, movement, varied]] of Object.entries(locales)) {
  const { firstName: _, ...schedule } = plan({ phone: frenchPhone, language, firstName });
  const active = { ...schedule, sealedFirstName };
  const button = { type: "URL", url: "https://v2.vyva.life/wellness/scheduled#{{1}}" };
  const template = {
    name: templateName(active),
    status: "APPROVED",
    category: "UTILITY",
    language: locale(language),
    components: [{ type: "BUTTONS", buttons: [button] }],
  };
  assert.equal(approved(template, active, france), false);
  assert.equal(approved(template, active, { ...route, country: "ES" }), true);
  assert.equal(approved({
    ...template,
    components: [...template.components, { type: "BODY", text: "VYVA. {{1}} Activity: {{2}}. Continue." }],
  }, active, france), true);
  const video = offer(active, frenchPhone, now, france, key);
  assert.deepEqual(video.body.template.components[0], {
    type: "body",
    parameters: [greeting, movement].map((text) => ({ type: "text", text })),
  });
  assert.equal(video.body.template.components[1].index, "0");
  assert.equal(JSON.stringify(video.state).includes(firstName), false);
  const both = offer({ ...active, channel: "whatsapp" }, frenchPhone, now, france, key);
  assert.equal(both.body.template.components[0].parameters[1].text, varied);
  assert.deepEqual(both.body.template.components.slice(1).map(({ sub_type, index }) => [sub_type,index]), [
    ["quick_reply", "0"], ["url", "1"],
  ]);
  assert.equal(offer(schedule, frenchPhone, now, france, key).body.template.components[0].parameters[0].text,
    greeting.replace(" " + firstName, ""));
  assert.equal(offer(active, phone, now, { ...route, country: "ES" }, key).body.template.components[0].type, "button");
}

for (const id of [
  "tai-chi",
  "sit-to-stand",
  "heel-raises",
  "wall-push-ups",
  "side-steps",
])
  assert(!plan({ position: "assis", jeux: ["garden", id] }));
for (const b of [
  { mode: "voix" },
  { mode: "ecran" },
  { jeux: ["garden"] },
  { jeux: ["chair-yoga"] },
  { jeux: ["seated-yoga", "fake"] },
  { consent: false },
  { tentatives: 6 },
  { delai: 5 },
  { canal: "whatsapp" },
  { duree: 25 },
  { duree: null },
  { duree: "" },
  { duree: [10] },
])
  assert(!plan(b));
// New setup omits duration. No video countdown or artificial half-session.
const automatic = ({ mode, jeux }) =>
  plan({ mode, jeux, position: mode === "voix" ? "assis" : "mixte", duree: undefined, rythme: "modere" });
const seconds = (p) =>
  callBody(p, route, phone).conversation_initiation_client_data.dynamic_variables
    .duration_seconds;
const voiceOnly = automatic({ mode: "voix", jeux: ["garden"] });
const combined = automatic({
  mode: "duo",
  jeux: ["garden", "seated-yoga", "tai-chi"],
});
const screenOnly = automatic({ mode: "ecran", jeux: ["tai-chi"] });
assert.equal(seconds(voiceOnly), 120);
assert.equal(seconds(combined), 360);
assert.equal(seconds(screenOnly), 60);
for (const p of [screenOnly, combined]) {
  const saved = JSON.parse(JSON.stringify(p));
  assert.ok(!Object.hasOwn(saved, "minutes"));
  assert.ok(!Object.hasOwn(sessionData(saved), "duration_seconds"));
  assert.deepEqual(sessionData(saved).exercises, ["tai-chi"]);
}
assert.ok(!automatic({ mode: "duo", jeux: ["garden"] }));
assert.ok(!plan({ duree: undefined, consent: false }));
for (const [position, pos] of Object.entries({
  assis: "seated",
  appui: "supported_standing",
  mixte: "both",
}))
  for (const [rythme, pace] of Object.entries({
    doux: "very_gentle",
    modere: "gentle",
    tonique: "dynamic",
  }))
    for (const delai of [10, 15, 30]) {
      const p = plan({
        position,
        rythme,
        delai,
        jeux: ["seated-tai-chi", "chair-yoga"],
      });
      assert.equal(p.position, pos);
      assert.equal(p.pace, pace);
      assert.equal(p.delay, delai);
      assert.equal(p.retries, 2);
    }
for (const [mode, expected] of Object.entries({
  voix: "voice",
  ecran: "touch",
  duo: "dual",
}))
  for (const canal of ["appel", "whatsapp"])
    for (const language of ["fr", "es", "de", "en", "pt"])
      for (const duree of [5, 10, 15, 20, 30]) {
        const jeux = [
          ...(mode === "ecran" ? [] : ["seated-tai-chi", "seated-yoga"]),
          ...(mode === "voix" ? [] : ["tai-chi", "chair-yoga"]),
        ];
        const p = plan({
          mode,
          jeux,
          canal,
          language,
          duree,
          ...(canal === "whatsapp"
            ? { tentatives: undefined, delai: undefined }
            : { tentatives: 5 }),
        });
        assert.equal(p.mode, expected);
        assert.equal(p.channel, canal === "appel" ? "phone" : "whatsapp");
        assert.deepEqual(p.days, [1, 3]);
        assert.equal(p.end, null);
        let state = start(
          {
            ...p,
            attempt: 0,
            day: null,
            due: now,
            sender: route.phoneId,
            line: route.line,
          },
          now,
        );
        const session = state.session;
        if (canal === "whatsapp") {
          const o = offer(state, phone, now),
            buttons = o.body.template.components;
          const types = buttons.map((b) => b.sub_type);
          assert.deepEqual(
            types,
            mode === "voix"
              ? ["quick_reply"]
              : mode === "ecran"
                ? ["url"]
                : ["quick_reply", "url"],
          );
          assert(
            approved(
              {
                name: templateName(p),
                language: locale(language),
                status: "APPROVED",
                category: "UTILITY",
                components: [
                  {
                    type: "BUTTONS",
                    buttons: types.map((t) =>
                      t === "url"
                        ? {
                            type: "URL",
                            url: "https://v2.vyva.life/wellness/scheduled#{{1}}",
                          }
                        : { type: "QUICK_REPLY" },
                    ),
                  },
                ],
              },
              p,
            ),
          );
          if (mode === "ecran") {
            assert(!o.state.tap);
            continue;
          }
          const m = {
            receivedAt: new Date(now).toISOString(),
            replyTo: "wamid.x",
            payload: buttons[0].parameters[0].payload,
          };
          const sent = { ...o.state, message: hash(m.replyTo) };
          assert(!tapped(sent, m, route, now + 3600000));
          assert(!tapped(sent, { ...m, replyTo: "wrong" }, route, now));
          state = tapped(sent, m, route, now);
          assert(!tapped(state, m, route, now));
          assert.equal(state.retries, 0);
        }
        for (let i = 1; i <= p.retries + 1; i++) {
          const body = callBody(state, route, phone),
            init = body.conversation_initiation_client_data,
            dv = init.dynamic_variables;
          assert.equal(body.agent_id, wellnessAgent);
          assert.equal(init.branch_id, branch);
          assert.equal(
            init.conversation_config_override.agent.language,
            language,
          );
          assert.equal(Object.keys(dv).length, 17);
          assert.deepEqual(dv, {
            appointment_id: state.call,
            session_id: session,
            preferred_language: language,
            session_language: language,
            session_mode: expected,
            voice_exercises:
              mode === "ecran" ? "none" : "seated-tai-chi,seated-yoga",
            touch_exercises: mode === "voix" ? "none" : "tai-chi,chair-yoga",
            position: "both",
            pace: "very_gentle",
            duration_seconds:
              mode === "ecran" ? 60 : duree * (mode === "duo" ? 30 : 60),
            attempt: i,
            player_connected: "no",
            visit_context: "No prior information.",
            activity: mode === "ecran" ? "none" : "seated-tai-chi",
            inhale_seconds: 3,
            exhale_seconds: 4,
            check_in: "off",
          });
          const dispatched = {
            ...state,
            outcome: "dispatched",
            conversation: "c" + i,
          };
          const meta = {
            agent_id: wellnessAgent,
            conversation_id: dispatched.conversation,
          };
          const failure = {
            type: "call_initiation_failure",
            data: {
              ...meta,
              failure_reason: "busy",
              metadata: {
                type: "sip",
                body: { from_number: "+" + route.digits, to_number: phone },
              },
            },
          };
          const done = {
            type: "post_call_transcription",
            data: {
              ...meta,
              status: "done",
              conversation_initiation_client_data: init,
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
            },
          };
          const check = (event, v = dispatched) =>
            finish(v, event, route, phone, now);
          assert(!check(done, null));
          assert(!check(done, { ...dispatched, session: "wrong" }));
          for (const overrides of [
            { agent_id: "wrong" },
            { conversation_id: "wrong" },
            { metadata: {} },
          ])
            assert(!check({ ...done, data: { ...done.data, ...overrides } }));
          const complete = check(done);
          assert.equal(
            complete.linkPending,
            mode !== "voix" && canal === "appel",
          );
          assert(!check(done, complete));
          for (const status of [
            "refused",
            "cancelled",
            "safety",
            "stopped",
            undefined,
          ]) {
            done.data.analysis.data_collection_results.wellness_outcome.value =
              status;
            const v = check(done);
            assert(!v.linkPending && !v.attempt);
          }
          const missed = check(failure);
          assert(!check(failure, missed));
          assert.equal(
            missed.linkPending,
            mode !== "voix" && canal === "appel" && i > p.retries,
          );
          if (missed.linkPending) {
            const o = offer(missed, phone, now + 2000);
            assert.equal(o.state.expires, now + 3602000);
            assert(!o.state.tap);
            assert.equal(
              sessionData(missed).duration_seconds,
              duree * (mode === "duo" ? 30 : 60),
            );
          }
          if (i <= p.retries) {
            assert.equal(missed.due, now + 600000);
            state = start(missed, missed.due);
            assert.notEqual(state.call, dispatched.call);
          }
        }
      }
console.log("Wellness matrix passed");
if (process.argv.includes("--pglite")) {
  const { PGlite } = await import("@electric-sql/pglite");
  const db = new PGlite();
  await db.exec(
    "create temporary table communications_log(id uuid primary key, channel text, recipient text, purpose text, status text, metadata jsonb)",
  );
  await (await import("./brain-schedule.mjs")).database(db);
  const replies = [],
    reply = async (s) => replies.push(s);
  for (const text of [
    "STOP",
    "STOP VYVA",
    "STOP BRAIN",
    "STOP WELLNESS",
    "STOP BIEN-ÊTRE",
    "STOP BIENESTAR",
    "STOP BEM-ESTAR",
    "STOP WOHLBEFINDEN",
  ]) {
    await db.query("delete from pg_temp.communications_log");
    const all = ["STOP", "STOP VYVA"].includes(text),
      brain = text === "STOP BRAIN";
    const m = {
      from: phone,
      id: "wamid.stop",
      type: "text",
      text,
      receivedAt: new Date(now + 10000).toISOString(),
    };
    for (const [req, recv] of [
      [store.request, store.receive],
      [request, receiveBrain],
    ]) {
      let payload;
      await req(
        db,
        key,
        route,
        phone,
        plan({}),
        async (b) => {
          payload = b.template.components[1].parameters[0].payload;
          return "wamid.parent";
        },
        now,
      );
      await recv(
        db,
        key,
        route,
        {
          ...m,
          type: "button",
          payload,
          replyTo: "wamid.parent",
          receivedAt: new Date(now + 2000).toISOString(),
        },
        reply,
        now + 2000,
      );
    }
    const id = store.owner(key, phone).id,
      old = await store.read(db, id);
    assert(old.active);
    await store.receive(
      db,
      key,
      { ...route, phoneId: "wrong" },
      m,
      reply,
      now + 10000,
    );
    assert((await store.read(db, id)).active);
    await store.receive(db, key, route, m, reply, now + 10000);
    await receiveBrain(db, key, route, m, reply, now + 10000);
    await receive(db, key, route, m, () => false, reply, now + 10000);
    assert.equal(Boolean((await store.read(db, id)).active), brain);
    assert.equal(
      Boolean((await read(db, owner(key, phone).id)).active),
      !all && !brain,
    );
    assert.equal(
      (
        await db.query(
          "select count(*)::int as n from communications_log where metadata->>'phase'='stopped'",
        )
      ).rows[0].n,
      Number(all),
    );
    if (!brain) assert(!(await store.change(db, id, old, old)));
  }
  await db.close();
  console.log("STOP isolation and stale writes passed");
}
