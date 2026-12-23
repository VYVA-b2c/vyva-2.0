import { readFile } from "node:fs/promises";
import vm from "node:vm";
import assert from "node:assert/strict";
import { parseRequest } from "../../server/lib/publicCheckin.mjs";
const source = await readFile(
  new URL("./public-checkin.js", import.meta.url),
  "utf8",
);
const phone = "+34" + "6".padEnd(9, "0");
for (const wa of [false, true])
  for (const enabled of [false, true]) {
    process.env.CHECKIN_MEMORY_ENABLED = String(enabled);
    const nodes = [];
    const el = (tag) => {
      const node = {
        tag,
        style: {},
        isConnected: true,
        append() {},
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
      crypto,
      TextEncoder,
      Option: class {},
      document: { createElement: el },
      fetch: async () => ({ ok: true, json: async () => ({ enabled }) }),
      checkin: {
        message: () => wa,
        done: true,
        settings: () => ({
          canal: wa ? "whatsapp" : "telephone",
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
          profil: { sujets: ["musique"], autre: "football" },
        }),
      },
    };
    vm.runInNewContext(
      source + ';checkinInvite.render(document.createElement("section"))',
      ctx,
    );
    const read = async () => {
      for (let i = 0; i < 100; i++) {
        await new Promise((resolve) => setTimeout(resolve, 5));
        const link = nodes.filter((n) => n.tag === "a").at(-1);
        if (link?.href) {
          const text = new URL(link.href).searchParams.get("text");
          if (wa) {
            assert(text.includes("23:59 · Paris"));
            assert(!text.includes("VYVA2"));
            assert(!nodes.some((n) => n.type === "checkbox"));
            
              assert.equal(
                parseRequest({ type: "text", from: phone, text }).channel,
                "whatsapp",
              );
            return;
          }
          return parseRequest({
            type: "text",
            from: phone,
            text,
          });
        }
      }
      throw Error("missing test link");
    };
    const result = await read();
    if (wa) continue;
    assert.equal(result.time, "00:00");
    assert.equal(result.language, "fr");
    const checkbox = nodes.find((n) => n.type === "checkbox");
    if (!enabled) {
      assert(!checkbox);
      assert(!result.form);
      continue;
    }
    assert.equal(checkbox.checked, false);
    assert.equal(result.form.memory, false);
    assert.deepEqual(result.form.topics, ["musique"]);
    checkbox.checked = true;
    await checkbox.update();
    assert.equal((await read()).form.memory, true);
  }
console.log("PASS Site v39 mock form to real parser");
