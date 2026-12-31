import { describe, it, expect } from "vitest";
import { additions } from "./fixtures.js";
import { choicePublic } from "./project.js";
import { extraKeys, thinkCopy } from "../../../shared/thinkTouch.js";
describe("Think & Plan additions", () => {
  it("covers every locale and level with stable distinct IDs", () => {
    expect(new Set(additions.map((p) => p.id)).size).toBe(75);
    for (const language of Object.keys(thinkCopy))
      for (const key of extraKeys) {
        expect(
          additions
            .filter((p) => p.language === language && p.activityKey === key)
            .map((p) => p.level),
        ).toEqual([1, 2, 3, 4, 5]);
      }
  });
  it.each(additions)("projects only public fields for $id", (pack) => {
    const { payload, activityKey } = pack;
    const visible = choicePublic(activityKey, payload);
    expect(visible).toBeTruthy();
    expect(JSON.stringify(visible)).not.toContain('"answer"');
    for (const r of payload.rounds) {
      expect(r.choices.filter((c) => c.id === r.answer)).toHaveLength(1);
      expect(r.choices.some((c) => c.value === "undefined")).toBe(false);
    }
    const invalid = structuredClone(payload);
    Reflect.set(invalid.rounds[0], "question", { answer: "c0" });
    expect(choicePublic(activityKey, invalid)).toBeNull();
    Reflect.set(invalid.rounds[0], "question", "Ready?");
    Reflect.set(invalid.rounds[0].choices[0], "value", { answer: "c0" });
    expect(choicePublic(activityKey, invalid)).toBeNull();
  });
});
