/* eslint-disable @typescript-eslint/no-explicit-any -- test doubles for the pg pool and untyped fixtures */
import { describe, expect, it } from "vitest";
import { validateMemberEvent, ingestMemberEvent } from "./events";
import { snapshotState, createSnapshot, getSnapshot, MAX_EXPIRY_DAYS } from "./snapshots";
import { parseFilters, FilterError, filtersHash } from "./filters";
import { snapshotPayload } from "./service";

import { SUPPRESSED } from "../../../../shared/brainCoachDashboard";
const now = new Date("2026-12-01T10:00:00Z");
const fakePool = (script: Array<{ rows: any[]; rowCount?: number }>) => {
  const calls: Array<{ sql: string; params?: unknown[] }> = [];
  const connection = { query: async (sql: string, params?: unknown[]) => { if (["begin","commit","rollback"].includes(sql)) return {rows:[],rowCount:0}; calls.push({ sql, params }); const r = script.shift() ?? { rows: [] }; return { rowCount: r.rowCount ?? r.rows.length, ...r }; }, release() {} };
  return { calls, ...connection, connect: async () => connection } as any;
};

describe("validateMemberEvent", () => {
  const ok = { client_event_id: "evt-12345678", type: "listening", step_index: 1, device_type: "iOS" };
  it("accepts a whitelisted stage and normalises device", () => {
    const v = validateMemberEvent(ok, now) as any;
    expect(v.type).toBe("listening"); expect(v.deviceType).toBe("ios");
  });
  it("rejects engine-owned or unknown stages", () => {
    expect(validateMemberEvent({ ...ok, type: "completed" }, now)).toHaveProperty("error");
    expect(validateMemberEvent({ ...ok, type: "score_confirmed" }, now)).toHaveProperty("error");
  });
  it("rejects short ids, future and stale timestamps", () => {
    expect(validateMemberEvent({ ...ok, client_event_id: "x" }, now)).toHaveProperty("error");
    expect(validateMemberEvent({ ...ok, occurred_at: "2026-12-01T11:00:00Z" }, now)).toHaveProperty("error");
    expect(validateMemberEvent({ ...ok, occurred_at: "2026-11-29T10:00:00Z" }, now)).toHaveProperty("error");
  });
  it("ignores smuggled content fields", () => {
    const v = validateMemberEvent({ ...ok, transcript: "secret", answer: "42" }, now) as any;
    expect(JSON.stringify(v)).not.toContain("secret");
  });
});

describe("ingestMemberEvent", () => {
  const ev = validateMemberEvent({ client_event_id: "evt-12345678", type: "answering" }, now) as any;
  it("treats another member's session as not found and writes nothing", async () => {
    const pool = fakePool([{ rows: [] }]);
    expect(await ingestMemberEvent(pool, "member-b", "s1", ev)).toBe("not_found");
    expect(pool.calls).toHaveLength(1);
    expect(pool.calls[0].sql).toContain("profile_id = $2");
    expect(pool.calls[0].params).toEqual(["s1", "member-b"]);
  });
  it("refuses events on a closed session", async () => {
    const pool = fakePool([{ rows: [{ completed_at: now, abandoned: false }] }]);
    expect(await ingestMemberEvent(pool, "m", "s1", ev)).toBe("closed");
  });
  it("is idempotent on a repeated client_event_id", async () => {
    const pool = fakePool([{ rows: [{ completed_at: null, abandoned: false }] }, { rows: [{ x: 1 }] }]);
    expect(await ingestMemberEvent(pool, "m", "s1", ev)).toBe("duplicate");
    expect(pool.calls.some((c: any) => c.sql.includes("bc_emit_event"))).toBe(false);
  });
  it("returns duplicate after a session closes", async () => {
    const pool = fakePool([{rows:[{completed_at:now,abandoned:false}]},{rows:[{x:1}]}]);
    expect(await ingestMemberEvent(pool,"m","s1",ev)).toBe("duplicate");
    expect(pool.calls.some((c:any)=>c.sql.includes("bc_emit_event"))).toBe(false);
  });
  it("emits once when new", async () => {
    const pool = fakePool([{ rows: [{ completed_at: null, abandoned: false }] }, { rows: [] }, { rows: [] }]);
    expect(await ingestMemberEvent(pool, "m", "s1", ev)).toBe("accepted");
    expect(pool.calls.filter((c: any) => c.sql.includes("bc_emit_event"))).toHaveLength(1);
  });
});

describe("snapshotState", () => {
  const base = { expires_at: "2026-12-10T00:00:00Z", revoked_at: null };
  it("distinguishes ok, expired, revoked, missing", () => {
    expect(snapshotState(base, now)).toBe("ok");
    expect(snapshotState({ ...base, expires_at: "2026-11-30T00:00:00Z" }, now)).toBe("expired");
    expect(snapshotState({ ...base, revoked_at: "2026-12-01T09:00:00Z" }, now)).toBe("revoked");
    expect(snapshotState(undefined, now)).toBe("missing");
  });
  it("revocation wins over expiry and a malformed id is missing without a query", async () => {
    expect(snapshotState({ expires_at: "2026-11-30T00:00:00Z", revoked_at: "2026-11-29T00:00:00Z" }, now)).toBe("revoked");
    const pool = fakePool([]);
    expect((await getSnapshot(pool, "not-a-uuid", now)).state).toBe("missing");
    expect(pool.calls).toHaveLength(0);
  });
  it("returns no payload for an expired snapshot", async () => {
    const pool = fakePool([{ rows: [{ expires_at: "2026-11-30T00:00:00Z", revoked_at: null, payload: { secret: 1 } }] }]);
    const r: any = await getSnapshot(pool, "00000000-0000-0000-0000-000000000000", now);
    expect(r.state).toBe("expired"); expect(r.row).toBeUndefined();
  });
});

describe("filters", () => {
  it("rejects malformed and inverted dates and over-long periods instead of widening", () => {
    expect(() => parseFilters({ from: "tomorrow" }, now)).toThrow(FilterError);
    expect(() => parseFilters({ from: "2026-12-05", to: "2026-12-01" }, now)).toThrow(FilterError);
    expect(() => parseFilters({ from: "2026-01-01", to: "2026-12-01" }, now)).toThrow(FilterError);
  });
  it("defaults to real data only, and the hash is stable per filter set", () => {
    const f = parseFilters({}, now);
    expect(f.data).toBe("real");
    expect(filtersHash(f)).toBe(filtersHash(parseFilters({}, now)));
    expect(filtersHash(f)).not.toBe(filtersHash(parseFilters({ category: "memory" }, now)));
  });
});

describe("createSnapshot", () => {
  it("clamps expiry and stores an aggregate-only payload", async () => {
    const pool = fakePool([{ rows: [{ id: "id1", created_at: now, expires_at: now }] }]);
    const f = parseFilters({}, now);
    const overview: any = {
      generatedAt: now.toISOString(), period: { from: now.toISOString(), to: now.toISOString() }, previousPeriod: null, filters: f, includesSynthetic: false,
      headline: { completedSessions: { n: 2, d: 3 }, independentCorrect: { n: 1, d: 1 }, independentPoints: { n: 1, d: 1 }, hintUse: { n: 0, d: 1 }, unresolved: { n: 1, d: 3 }, skipped: 0, technicalFailures: 0 },
      previous: null, participation: [], scoreByActivity: [], contributions: {}, dailySeries: [],
      findings: [{ id: "f", title: "t", reason: "r", nextAction: "n", sessionLabels: ["S-AB12"], evidence: ["raw"], sample: { n: 1, d: 2 } }],
    };
    await createSnapshot(pool, "admin1", f, overview, undefined, 999, now);
    const stored = JSON.parse(pool.calls[0].params[6]);
    expect(new Date(pool.calls[0].params[2]).getTime() - now.getTime()).toBe(MAX_EXPIRY_DAYS * 86_400_000);
    expect(JSON.stringify(stored)).not.toContain("S-AB12");
    expect(JSON.stringify(stored)).not.toContain("raw");
    const p = snapshotPayload(overview);
    expect(p.findings[0]).not.toHaveProperty("sessionLabels");
  });

  it("hides small score totals and daily counts, not only the headline ratios", () => {
    const f = parseFilters({}, now);
    const overview: any = {
      generatedAt: now.toISOString(), period: { from: now.toISOString(), to: now.toISOString() }, previousPeriod: null, filters: f, includesSynthetic: false,
      headline: { completedSessions: { n: 1, d: 1 }, independentCorrect: { n: 1, d: 1 }, independentPoints: { n: 1, d: 1 }, hintUse: { n: 0, d: 1 }, unresolved: { n: 0, d: 1 }, skipped: 0, technicalFailures: 0 },
      previous: null, participation: [], contributions: {}, findings: [],
      scoreByActivity: [
        { activityKey: "reverse_digits", label: "Reverse Digits", category: "memory", confirmedPoints: 1, confirmedMax: 1, pending: 0, skipped: 0, technical: 0, scored: true },
        { activityKey: "target_count", label: "Target Counting", category: "focus", confirmedPoints: 40, confirmedMax: 50, pending: 0, skipped: 0, technical: 0, scored: true },
      ],
      dailySeries: [{ day: "2026-12-01", started: 1, completed: 1 }, { day: "2026-12-02", started: 12, completed: 9 }],
    };
    const p = snapshotPayload(overview);
    expect(p.scoreByActivity[0]).toMatchObject({ confirmedPoints: SUPPRESSED, confirmedMax: SUPPRESSED });
    expect(p.scoreByActivity[1]).toMatchObject({ confirmedPoints: 40, confirmedMax: 50 });
    expect(p.dailySeries[0]).toMatchObject({ started: SUPPRESSED, completed: SUPPRESSED });
    expect(p.dailySeries[1]).toMatchObject({ started: 12, completed: 9 });
  });
});
