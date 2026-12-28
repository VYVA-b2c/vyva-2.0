import { expect, it } from "vitest";
import { scheduledRelayPoolOptions } from "./scheduled-relay-pool-options.js";

const primary = "postgresql://postgres.fixture:fake@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=require";
const candidate = primary.replace(":5432/", ":6543/").replace("sslmode=require", "sslmode=verify-full");
it("is disabled by default and uses the existing session client", () => {
  expect(scheduledRelayPoolOptions(primary, undefined)).toBeNull();
  expect(scheduledRelayPoolOptions(primary, "")).toBeNull();
});
it("restricts the dedicated pool to the same Supabase tenant and transaction port", () => {
  const result = scheduledRelayPoolOptions(primary, candidate);
  expect(result).toMatchObject({ max: 2, idleTimeoutMillis: 5000, connectionTimeoutMillis: 5000 });
  expect(new URL(result!.connectionString).port).toBe("6543");
  expect(new URL(result!.connectionString).searchParams.get("sslmode")).toBe("verify-full");
});
it("rejects tenant, host, database, port and protocol mismatches without exposing credentials", () => {
  for (const invalid of [primary, candidate.replace("postgres.fixture","postgres.other"),
    candidate.replace("aws-0","aws-1"), candidate.replace("/postgres?", "/other?"),
    candidate.replace("postgresql:", "http:"), candidate.replace("sslmode=verify-full","sslmode=disable"), candidate.replace("sslmode=verify-full","sslmode=require"),
    candidate + "&host=evil.invalid", candidate + "&sslmode=disable", candidate + "#fragment"]) {
    expect(() => scheduledRelayPoolOptions(primary, invalid)).toThrow(/^Invalid scheduled Brain Coach transaction pool configuration$/);
  }
  expect(() => scheduledRelayPoolOptions(undefined, candidate)).toThrow();
});
