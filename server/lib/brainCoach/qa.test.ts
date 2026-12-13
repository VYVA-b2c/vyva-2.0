import { describe, expect, it } from "vitest";
import { compare, runComparison } from "./qa.js";

describe("synthetic coach comparison", () => {
  it("keeps the original replies and isolates failures", async () => {
    const results = await runComparison(async (intent, facts) => {
      if (intent === "programme") return "Your plan is Memory support.";
      if ("score" in facts && facts.score === 2) throw Error("private provider details");
      return "You got 50 out of 100.";
    });
    expect(results.map(r => r.status)).toEqual(["Pass", "Unavailable", "Pass", "Review"]);
    expect(results[2].message).toBe("You got 50 out of 100.");
    expect(JSON.stringify(results)).not.toContain("private provider");
  });
  it("checks a single Berlin time across the daylight saving change", async () => {
    const now = new Date("2026-03-27T14:00:00Z");
    const reply = "Memory support on 29 March 2026 at 11:00 offers Memory Match (Touch) and Opposites (Voice). Use Open touch game or Call me in WhatsApp.";
    async function check(message: string) {
      let scheduled;
      const rows = await runComparison(async (_, facts) => {
        if ("startMethod" in facts) scheduled = facts;
        return message;
      }, now);
      expect(scheduled).toMatchObject({ scheduledFor: "2026-03-29T11:00:00+02:00", startMethod: "dual" });
      return rows[3].status;
    }
    expect(await check(reply)).toBe("Pass");
    expect(await check(reply.replace("11:00", "11:00 CEST"))).toBe("Pass");
    for (const zone of ["UTC", "GMT", "CET", "BST", "UTC+01:00", "London time"]) {
      expect(await check(reply.replace("11:00", "11:00 " + zone))).toBe("Review");
    }
    const winter = reply.replace("29 March", "29 December");
    for (const zone of ["CET", "CEST"]) {
      const rows = await runComparison(async () => winter.replace("11:00", "11:00 " + zone), new Date("2026-12-27T14:00:00Z"));
      expect(rows[3].status).toBe(zone === "CET" ? "Pass" : "Review");
    }
    for (const bad of [reply + " Or 12:00", reply.replace("11:00", "09:00"),
      reply.replace("29 March", "30 March"), reply.replace("Opposites", "Other"),
      reply.replace("Call me", "Play")]) expect(await check(bad)).toBe("Review");
  });
  it("distinguishes the live Berlin offset from a second time", async () => {
    const reply = "Your assigned programme is Memory support. Next, you have a dual session with Memory Match (Touch) and Opposites (Voice) scheduled for 2026-12-15 at 11:00 (+01:00); to start, use Open touch game or Call me in the same WhatsApp reminder.";
    const now = new Date("2026-12-13T10:00:00Z");
    for (const zone of ["(+01:00)", "UTC+01:00", "(+02:00)", "UTC", "(+01:00) or 12:00"]) {
      const rows = await runComparison(async () => reply.replace("(+01:00)", zone), now);
      expect(rows[3].status).toBe(["(+01:00)", "UTC+01:00"].includes(zone) ? "Pass" : "Review");
    }
  });
  it("flags mismatched, missing and contradictory results", () => {
    expect(compare("2/3", "2/3")).toBe("Pass");
    expect(compare("2/3", "12/30")).toBe("Fail");
    expect(compare("2/3", "2/3 and 1/3")).toBe("Fail");
    expect(compare("2/3", "Well done")).toBe("Review");
    expect(compare("Memory support", "Not Memory support")).toBe("Review");
  });
});
