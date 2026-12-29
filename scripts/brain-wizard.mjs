import vm from "node:vm";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { plan } from "../server/lib/brainSchedule.mjs";
const source = await readFile(
  new URL("../sites/vyva-demo/public-checkin.js", import.meta.url),
  "utf8",
);
for (const canal of ["appel", "whatsapp"])
  for (const mixed of [true, false]) {
    const nodes = [],
      requests = [];
    const createElement = (tag) => {
      const n = {
        tag,
        append() {},
        setAttribute() {},
        querySelectorAll: () => [],
        replaceChildren() {},
        contains: () => true,
        focus() {},
      };
      nodes.push(n);
      return n;
    };
    const ctx = {
      topicsChosen: new Set(mixed ? [0, 1] : [1]),
      location: { hash: "" },
      AbortSignal,
      document: { createElement },
      checkin: {
        done: true,
        settings: () => ({ canal: "whatsapp", jours: "1,3", heure: "23:55" }),
      },
      personal: { forCheckin: () => ({}) },
      contacts: {
        firstName: () => "Test",
        phone: () => "+34600000000",
        firstName: () => "Test",
        language: () => "fr",
        availability: () => "",
      },
      brain: {
        done: true,
        settings: () => ({
          mode: "duo",
          canal,
          jours: "13",
          debut: "2029-01-03",
          fin: "sans_fin",
          heure: "22:30",
          niveau_voix: "3",
          niveau_ecran: "4",
          jeux: ["word_order", "memory_match"],
          ...(canal === "appel" ? { tentatives: "3", delai: "10" } : {}),
        }),
      },
      fetch: async (url, settings) => {
        requests.push([url, JSON.parse(settings.body)]);
        return { status: 202, json: async () => ({ status: "pending" }) };
      },
    };
    vm.runInNewContext(
      source + ';checkinInvite.render(document.createElement("section"))',
      ctx,
    );
    await nodes.find((n) => n.tag === "button").onclick();
    assert.equal(requests.length, mixed ? 2 : 1);
    assert.equal(
      requests[0][0],
      "https://v2.vyva.life/api/public/brain/confirm",
    );
    const p = plan(requests[0][1], Date.parse("2028-01-01"));
    assert.equal(p.language, "fr");
    assert.equal(p.end, null);
    assert.deepEqual(p.days, [1, 3]);
    assert.equal(p.retries, canal === "appel" ? 2 : 0);
    assert.equal(p.delay, canal === "appel" ? 10 : 0);
    assert.equal(p.whatsappVoiceCall, canal === "whatsapp" ? true : undefined);
    if (mixed)
      assert.equal(
        requests[1][0],
        "https://v2.vyva.life/api/public/checkin/confirm",
      );
  }
console.log("Wizard fixtures passed");
