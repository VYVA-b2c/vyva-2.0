import { describe, expect, it } from "vitest";
import { compare, runComparison } from "./qa.js";

describe("synthetic coach comparison", () => {
  it("keeps the original replies and isolates failures", async () => {
    const results = await runComparison(async (intent, facts) => {
      if (intent === "programme") return "Your plan is Memory support.";
      if ("score" in facts && facts.score === 2) throw Error("private provider details");
      return "You got 50 out of 100.";
    });
    expect(results.map(r => r.status)).toEqual(["Pass", "Unavailable", "Pass"]);
    expect(results[2].message).toBe("You got 50 out of 100.");
    expect(JSON.stringify(results)).not.toContain("private provider");
  });
  it("flags mismatched, missing and contradictory results", () => {
    expect(compare("2/3", "2/3")).toBe("Pass");
    expect(compare("2/3", "12/30")).toBe("Fail");
    expect(compare("2/3", "2/3 and 1/3")).toBe("Fail");
    expect(compare("2/3", "Well done")).toBe("Review");
    expect(compare("Memory support", "Not Memory support")).toBe("Review");
  });
});
