import assert from "node:assert/strict";
import { pick, mentioned } from "../server/memory/callerIdeas.mjs";
import library from "../server/memory/year-of-conversations.json" with { type: "json" };
import {
  beforeCall,
  extract,
  variables,
} from "../server/memory/checkinFacts.mjs";
import { propose } from "../server/memory/memoryWriter.mjs";
import { approach, label, recordMood } from "../server/lib/checkinMood.mjs";
const env = { ...process.env };
try {
  for (const k of ["MEMORY", "MEMORY_WRITER", "VOICE_CHANGES", "MOOD"])
    delete process.env["CHECKIN_" + k + "_ENABLED"];
  assert.deepEqual(await beforeCall(null, "fr", () => assert.fail()), {});
  process.env.CHECKIN_MEMORY_ENABLED = "true";
  for (const l of ["en", "es", "fr", "de", "pt", "it", "ar"]) {
    const sentence = {
      en: "I like music",
      es: "Me gusta la música",
      fr: "J’aime la musique",
      de: "Ich mag Musik",
      pt: "Gosto de música",
      it: "Mi piace la musica",
      ar: "أحب الموسيقى",
    }[l];
    const facts = extract(
      {
        status: "done",
        metadata: { call_duration_secs: 50 },
        transcript: [sentence, "I feel sad", "I take medication"].map(
          (message) => ({ role: "user", message }),
        ),
      },
      l,
    );
    assert.equal(facts.length, 1);
    const result = variables(null, l, { facts, note: facts[0] });
    assert.notEqual(result.memories, "none");
    assert(!JSON.stringify(result).includes("undefined"));
  }
  for (const read of [
    async () => {
      throw Error();
    },
    async () => new Promise(() => {}),
  ]) {
    const v = await beforeCall({ topics: [], memory: true }, "en", read);
    assert.equal(Object.keys(v).length, 10);
    assert.equal(v.memories, "none");
    assert.equal(v.call_approach, "usual");
  }
  assert.equal(new Set(library.map((x) => x.code)).size, 624);
  assert.deepEqual(
    mentioned(
      [library[0].code],
      [
        { role: "agent", message: library[0].opener },
        { role: "user", message: "A big bowl of rice." },
      ],
    ),
    [library[0].code],
  );
  assert.deepEqual(
    mentioned(
      [library[0].code],
      [{ role: "agent", message: library[0].opener }],
    ),
    [],
  );
  const day = "2030-01-03",
    fixed = () => 0;
  const three = JSON.parse(pick([], [], {}, day, fixed));
  assert.equal(new Set(three.map((x) => x.code.split("-")[0])).size, 3);
  assert.equal(pick(["musique"], ["musique"]), "none");
  const history = {};
  for (let i = 0; i < 12; i++) {
    const month = String(i + 1).padStart(2, "0");
    const str = pick(["musique"], [], history, "2030-" + month + "-01", fixed);
    assert(str.length <= 1200);
    for (const x of JSON.parse(str)) {
      assert(x.code.startsWith("MUS-"));
      assert(!history[x.code]);
      history[x.code] = "2030-" + month + "-01";
      const { months } = library.find((y) => y.code === x.code);
      assert(!months.length || months.includes(i + 1));
    }
  }
  const all = Object.fromEntries(library.map((x) => [x.code, day]));
  assert.equal(pick([], [], all, "2030-07-02"), "none");
  assert.equal(JSON.parse(pick([], [], all, "2030-07-03")).length, 3);
  for (const fail of [
    () => {
      throw Error();
    },
    () => ({ facts: ["medical"], note: null, discussed: [] }),
    () => ({ facts: [], note: null, discussed: ["X"] }),
  ]) {
    let n = 0;
    assert.equal(
      await propose({ candidates: [], codes: [], mentions: [] }, () => {
        n++;
        return fail();
      }),
      null,
    );
    assert.equal(n, 2);
  }
  const now = Date.now(),
    bad = { date: now, label: "low" };
  assert(!label());
  assert(!label({ num_scored_user_turns: 3, overall_label: "negative" }));
  assert.equal(
    label({ num_scored_user_turns: 4, overall_label: "negative" }),
    "low",
  );
  assert.equal(approach([bad], true, now), "gentle");
  assert.equal(approach([bad], false, now), "usual");
  assert.equal(approach([bad, bad], false, now), "gentle");
  assert.equal(
    approach(
      [bad, bad].map((x) => ({ ...x, label: "frustrated" })),
      false,
      now,
    ),
    "brief",
  );
  assert.equal(approach([bad, bad], true, now + 15 * 86400000), "usual");
  await recordMood(null, null, null, null, () => assert.fail());
} finally {
  for (const k of Object.keys(process.env))
    if (k.startsWith("CHECKIN_") && !(k in env)) delete process.env[k];
  for (const k in env) if (k.startsWith("CHECKIN_")) process.env[k] = env[k];
}
