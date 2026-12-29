import { describe, expect, it } from "vitest";
import { databasePoolOptions } from "./db-pool-options.js";

describe("databasePoolOptions", () => {
  const sessionUrl = "postgresql://test:test@aws-0-example.pooler.supabase.com:5432/postgres";
  it("limits Vercel session-mode pool connections", () => {
    expect(databasePoolOptions(sessionUrl, true)).toEqual({ max: 2, idleTimeoutMillis: 5000 });
    expect(databasePoolOptions(sessionUrl.replace(":5432", ""), true)).toEqual({ max: 2, idleTimeoutMillis: 5000 });
  });
  it("preserves defaults outside the Vercel session pooler", () => {
    for (const [url, isVercel] of [
      [sessionUrl, false],
      [sessionUrl.replace(":5432", ":6543"), true],
      ["postgres://test:test@db.example.supabase.co:5432/postgres", true],
      ["postgres://test:test@localhost:5432/postgres", true],
      ["postgres://test:test@aws-0-example.pooler.supabase.com.example.org:5432/postgres", true],
      ["https://aws-0-example.pooler.supabase.com:5432/postgres", true],
      ["invalid", true],
    ] as const) {
      expect(databasePoolOptions(url, isVercel)).toEqual({});
    }
  });
});
