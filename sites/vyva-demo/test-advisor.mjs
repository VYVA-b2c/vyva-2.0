// Offline check of the Personal Advisor activity. Run: node sites/vyva-demo/test-advisor.mjs
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import assert from "node:assert/strict";
const read = (name) => readFile(new URL(name, import.meta.url), "utf8");
const source = await read("./advisor.js");
const proposal = await read("./advisor-agent-proposal.md");
function load(voice) {
  const el = () => ({ hidden: true, append() {}, querySelector: () => null, classList: { remove() {}, toggle() {} } });
  const nodes = {}, other = { visible: false };
  const ctx = {
    $: (s) => (nodes[s] ??= el()), document: { createElement: el }, topics: Array(7), topicsChosen: new Set(),
    checkin: other, brain: other, med: other, health: other, concierge: other, wellness: other,
    journey: { decorate() {} }, wizard: { single() {} },
  };
  const code = voice ? source.replace("advisorVoice=false", "advisorVoice=true") : source;
  return vm.runInNewContext(code + ";advisor", ctx);
}
// Voice stays off until the agent has the tool, and the agent is told so.
assert.match(source, /^const advisorVoice=false$/m);
assert.match(load(false).update({ action: "ouvrir" }), /uniquement à l’écran.*N’utilisez aucun outil/);
assert.doesNotMatch(source, /fetch\(|XMLHttpRequest|sendBeacon|<input|<textarea|localStorage/);
assert.doesNotMatch(source, /\d+ ?(€|euros?|jours|%)/i, "no price, rate or legal period");
// Answer every question of every subject, collecting all codes on the way.
const codes = new Map();
const options = (text) => JSON.parse(text.match(/\{.*?\}/)[0]);
const subjects = Object.keys(options(load(true).update({ action: "ouvrir" })));
assert.deepEqual(subjects, ["comparer", "courrier", "arnaque", "droits", "logement"]);
for (const sujet of subjects) {
  const a = load(true);
  a.update({ action: "ouvrir", sujet });
  for (const key of ["produit", "priorite", "expediteur", "besoin", "fait", "recu", "achat", "souci", "aide", "critere", "pays", "suite"]) {
    const before = a.recap(), choices = Object.keys(options(a.info()));
    a.update({ action: "modifier", [key]: choices[0] });
    if (a.recap() !== before) codes.set(key, choices);
  }
  assert.equal(a.done, false);
  a.update({ action: "confirmer" });
  assert.equal(a.done, true, sujet);
  assert.ok(a.example() && a.notice.includes("Aucune recherche"));
  a.update({ action: "modifier", sujet: sujet === "arnaque" ? "droits" : "arnaque" });
  assert.equal(a.done, false);
  assert.equal(a.recap().split(" — ").length, 1, "answers of the previous subject are dropped");
}
assert.equal(codes.size, 12);
for (const [key, list] of [["sujet", subjects], ...codes])
  assert.ok(proposal.includes(`| \`${key}\` | ${list.map((c) => `\`${c}\``).join(", ")} |`), `proposal lists ${key}`);
// Urgent bank advice only when information or money was given.
for (const [fait, urgent] of [["rien", false], ["lien", false], ["donnees", true], ["argent", true]]) {
  const a = load(true);
  const reply = a.update({ action: "ouvrir", sujet: "arnaque", fait });
  assert.equal(/appelez votre banque/.test(reply), urgent, fait);
  assert.equal(!!a.warning(), urgent, fait);
}
// Unknown codes, prototype names and double answers are refused.
for (const bad of ["inconnu", "constructor", "comparer,droits"]) {
  const a = load(true);
  a.update({ action: "ouvrir", sujet: bad });
  assert.equal(a.recap(), "", bad);
}
console.log("PASS Personal Advisor activity");
