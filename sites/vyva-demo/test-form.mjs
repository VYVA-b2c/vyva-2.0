import { readFile } from "node:fs/promises";
import vm from "node:vm";
import assert from "node:assert/strict";
import { schedule } from "../../server/lib/publicCheckin.mjs";
const source = await readFile(
  new URL("./public-checkin.js", import.meta.url),
  "utf8",
);
const phone = "+34" + "6".padEnd(9, "0");
for (const wa of [false, true])
  for (const enabled of [false, true]) {
    process.env.CHECKIN_MEMORY_ENABLED = String(enabled);
    const nodes = []; let payload;
    const el = (tag) => {
      const node = {
        tag,
        style: {},
        isConnected: true,
        append() {},insertBefore(){},setAttribute(){},contains(){return true},querySelectorAll(){return []},
        add() {},
        remove() {
          this.isConnected = false;
        },
        removeAttribute() {
          delete this.href;
        },
        addEventListener(_, fn) {
          this.update = fn;
        },
        value: "",
      };
      nodes.push(node);
      return node;
    };
    const ctx = {
      topicsChosen: new Set([0]),
      location: { hash: "" },
      AbortSignal,crypto,
      TextEncoder,
      Option: class {},
      document: { createElement: el },
      fetch: async (url,options) => {
        if(options.method==="POST"){
          assert.equal(url,"https://v2.vyva.life/api/public/checkin/confirm");
          assert.equal(options.redirect,"error");
          payload=JSON.parse(options.body);
          return {status:429};
        }
        return {ok:true,json:async()=>({enabled,mood:true})};
      },
      checkin: {
        message: () => wa,
        done: true,
        settings: () => ({
          canal: wa ? "whatsapp" : "appel",
          jours: "1",
          heure: wa ? "23:59" : "00:00",
          tentatives: 1,
        }),
        recap: () => "",
      },
      contacts: {
        phone: () => phone,
        firstName: () => "Fiction",
        language: () => "fr",
        availability: () => false,
      },
      personal: {
        forCheckin: () => ({
          proche: { nom: "Ana", numero: "+34600000001", quand: "un", canal: "appel", autorisation: "oui", accord: "oui" },
          profil: { sujets: ["musique"], autre: "football" },
        }),
      },
    };
    vm.runInNewContext(
      source + ';checkinInvite.render(document.createElement("section"))',
      ctx,
    );
    await new Promise(resolve=>setImmediate(resolve));
    const action=nodes.find(n=>n.tag==="button");
    assert(!nodes.some(n=>n.tag==="a"));
    await action.onclick();
    const result=schedule(payload);
    assert.equal(result.proche?.participant_first_name,wa?undefined:"Fiction");
    assert.equal(result.proche?.numero,wa?undefined:"+34600000001");
    assert.equal(result.channel,wa?"whatsapp":"phone");
    assert.equal(result.language,"fr");
    assert.equal(result.time,wa?"23:59":"00:00");
    const checkbox=nodes.find(n=>n.type==="checkbox");
    if(wa||!enabled){assert(!checkbox);assert(!result.form);continue}
    assert.equal(checkbox.checked,false);
    assert.equal(result.form.memory,false);
    const mood=nodes.filter(n=>n.type==="checkbox")[1];
    assert.equal(mood.checked,false);
    assert.equal(result.form.mood,false);
    process.env.CHECKIN_MOOD_ENABLED="true";
    mood.checked=true;
    assert.deepEqual(result.form.topics,["musique"]);
    checkbox.checked=true;
    await action.onclick();
    assert.equal(schedule(payload).form.memory,true);
    assert.equal(schedule(payload).form.ai_memory,true);
    assert.equal(schedule(payload).form.mood,true);
  }
console.log("PASS wizard request formatting");
