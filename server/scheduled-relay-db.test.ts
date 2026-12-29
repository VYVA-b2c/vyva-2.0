import { afterEach, expect, it, vi } from "vitest";
const fixtures = vi.hoisted(() => {
  const sessionDb = { kind: "session" };
  const transactionDb = { kind: "transaction" };
  const on = vi.fn();
  const pool = vi.fn(function () { return { on }; });
  const drizzle = vi.fn(() => transactionDb);
  return { sessionDb, transactionDb, on, pool, drizzle };
});
vi.mock("./db.js", () => ({ db: fixtures.sessionDb }));
vi.mock("pg", () => ({ default: { Pool: fixtures.pool } }));
vi.mock("drizzle-orm/node-postgres", () => ({ drizzle: fixtures.drizzle }));
import { scheduledRelayDatabase } from "./scheduled-relay-db.js";

afterEach(() => vi.unstubAllEnvs());

it("creates no second pool by default; explicitly configured relay uses one dedicated client", () => {
  const primary = "postgresql://postgres.fixture:fake@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=require";
  const candidate = primary.replace(":5432/", ":6543/").replace("sslmode=require", "sslmode=verify-full");
  vi.stubEnv("DATABASE_URL", primary);
  vi.stubEnv("BC_RELAY_TRANSACTION_DATABASE_URL", "");
  expect(scheduledRelayDatabase()).toBe(fixtures.sessionDb);
  expect(fixtures.pool).not.toHaveBeenCalled();
  vi.stubEnv("BC_RELAY_TRANSACTION_DATABASE_URL", candidate);
  expect(scheduledRelayDatabase()).toBe(fixtures.transactionDb);
  expect(scheduledRelayDatabase()).toBe(fixtures.transactionDb);
  expect(fixtures.pool).toHaveBeenCalledTimes(1);
  expect(fixtures.drizzle).toHaveBeenCalledTimes(1);
  expect(fixtures.on).toHaveBeenCalledWith("error", expect.any(Function));
  vi.stubEnv("BC_RELAY_TRANSACTION_DATABASE_URL", candidate.replace(":fake@", ":rotated@"));
  expect(() => scheduledRelayDatabase()).toThrow(/restart required/);
  expect(fixtures.pool).toHaveBeenCalledTimes(1);
});
