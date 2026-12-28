import { describe, expect, it } from "vitest";
import { readInterests, validTopics, overrides } from "./companionPreferences.js";

describe("Companion conversation choices", () => {
  it("uses supported existing B2C hobbies without copying other account data", () => {
    const section = {hobbies:["Reading","Book club","Travel","Chess"], personality:{style:"private"}};
    expect(readInterests(section)).toEqual({topics:["voyages","lecture"], completed:true});
    const companion = overrides(section, ["lecture","musique"]);
    expect(companion).toEqual({include:["musique"],exclude:["voyages"]});
    expect(readInterests({...section, companion}).topics).toEqual(["musique","lecture"]);
    expect(section.hobbies).toContain("Travel");
    expect(readInterests({...section, companion, hobbies:["Gardening","Travel"]}).topics)
      .toEqual(["jardinage","musique"]);
  });

  it("distinguishes no profile from an explicit empty preference", () => {
    expect(readInterests({hobbies:["Chess"]}).completed).toBe(false);
    expect(readInterests({companion:overrides({}, [])})).toEqual({topics:[],completed:true});
  });

  it("accepts only known unique codes", () => {
    expect(validTopics(["famille","actualites"])).toBe(true);
    for (const invalid of [["sport","sport"],["__proto__"],["memory"],[1],null,{}]) {
      expect(validTopics(invalid)).toBe(false);
    }
  });
});
