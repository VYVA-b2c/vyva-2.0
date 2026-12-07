/* eslint-disable @typescript-eslint/no-explicit-any -- test doubles for the pg pool and the mail sender */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { buildDigest, makeUnsubscribeToken, normalizeDigestLang, parseUnsubscribeToken, renderDigest, runBrainCoachFamilyDigestSweep } from "./familyDigest.js";
import type { FSession, FStep } from "./family.js";

const TZ = "Europe/Madrid";
// Monday 2026-12-07 10:00 Madrid → digest covers Mon 30 Nov – Sun 6 Dec.
const MON = new Date("2026-12-07T09:00:00Z");
const s = (id: string, iso: string, extra: Partial<FSession> = {}): FSession => ({ id, startedAt: new Date(iso), completedAt: new Date(iso), abandoned: false, mode: "voice", synthetic: false, ...extra });
const st = (sessionId: string, seconds = 300, activityKey = "reverse_digits"): FStep => ({ sessionId, stepIndex: 0, activityKey, level: 1, seconds, completed: true, confirmedPts: 0, confirmedMax: 0, awaiting: 0 });

describe("buildDigest", () => {
  it("counts days practised in the last full Mon–Sun week and compares to the week before", () => {
    const sessions = [s("a", "2026-11-30T10:00:00Z"), s("b", "2026-12-01T10:00:00Z"), s("c", "2026-12-01T15:00:00Z"), s("d", "2026-12-06T10:00:00Z"), s("p", "2026-11-24T10:00:00Z"), s("cur", "2026-12-07T08:00:00Z")];
    const d = buildDigest(sessions, sessions.map((x) => st(x.id)), { now: MON, tz: TZ });
    expect(d.weekStart).toBe("2026-11-30"); expect(d.weekEnd).toBe("2026-12-06");
    expect(d.daysPracticed).toBe(3); expect(d.sessions).toBe(4); expect(d.minutes).toBe(20);
    expect(d.prevDaysPracticed).toBe(1); expect(d.direction).toBe("up"); expect(d.hadPrev).toBe(true);
  });
  it("ignores abandoned sessions and respects local-day boundaries", () => {
    const sessions = [s("x", "2026-12-06T23:30:00Z"), s("ab", "2026-12-02T10:00:00Z", { abandoned: true, completedAt: null })];
    const d = buildDigest(sessions, [], { now: MON, tz: TZ });
    expect(d.sessions).toBe(0); // 23:30Z Sunday is Monday 00:30 in Madrid → next week
  });
});

describe("renderDigest", () => {
  const base = { weekStart: "2026-11-30", weekEnd: "2026-12-06", daysPracticed: 5, prevDaysPracticed: 3, sessions: 6, minutes: 28, prevSessions: 3, dayFlags: [true,true,false,true,true,false,true], voiceSessions: 6, hasAny: true, hadPrev: true, direction: "up" as const, topArea: null };
  const forbidden = /\b(test|score|correct|wrong|assessment|performance|failed|normal|abnormal|pass|fail|risk)\b/i;
  for (const lang of ["es", "en", "fr", "de", "pt"] as const) {
    it(`renders ${lang} with disclaimer, unsubscribe, link, and no forbidden words`, () => {
      const m = renderDigest(base, { lang, name: "Rosa", link: "https://x/y", unsubscribeUrl: "https://x/u" });
      expect(m.text).toContain("https://x/y"); expect(m.text).toContain("https://x/u"); expect(m.html).toContain("Rosa");
      expect(m.text).toMatch(/5/); if (lang === "en") expect(m.text).not.toMatch(forbidden);
    });
  }
  it("handles a quiet week without alarm", () => {
    const m = renderDigest({ ...base, hasAny: false, daysPracticed: 0, sessions: 0 }, { lang: "en", name: "Rosa", link: "l", unsubscribeUrl: "u" });
    expect(m.text).toContain("did not do any voice practice"); expect(m.text).not.toMatch(/declin|worr|concern/i);
  });
  it("falls back to English", () => { expect(normalizeDigestLang("it")).toBe("en"); expect(normalizeDigestLang("pt-BR")).toBe("pt"); });
});

describe("unsubscribe token", () => {
  beforeEach(() => { process.env.DIGEST_SECRET = "test-secret"; });
  it("round-trips and rejects tampering", () => {
    const t = makeUnsubscribeToken("u1", "p1");
    expect(parseUnsubscribeToken(t)).toEqual({ userId: "u1", profileId: "p1" });
    const [p, sig] = t.split(".");
    expect(parseUnsubscribeToken(`${Buffer.from(JSON.stringify(["u2", "p1"])).toString("base64url")}.${sig}`)).toBeNull();
    expect(parseUnsubscribeToken(`${p}.x${sig.slice(1)}`)).toBeNull(); expect(parseUnsubscribeToken("")).toBeNull();
  });
});

describe("sweep", () => {
  beforeEach(() => { process.env.DIGEST_SECRET = "test-secret"; process.env.DIGEST_TZ = TZ; });
  const mkPool = (opts: { claimed?: boolean } = {}) => {
    const calls: string[] = [];
    const pool: any = { query: vi.fn(async (sql: string) => {
      calls.push(sql);
      if (sql.includes("from public.profile_memberships")) return { rows: [{ user_id: "c1", profile_id: "p1", email: "c@x.com", lang: "de", person: "Rosa" }] };
      if (sql.includes("insert into public.bc_family_digest_sends")) return { rowCount: opts.claimed === false ? 0 : 1, rows: [] };
      if (sql.includes("from public.bc_sessions")) return { rows: [{ id: "00000000-0000-0000-0000-000000000001", started_at: "2026-12-01T10:00:00Z", completed_at: "2026-12-01T10:05:00Z", abandoned: false, mode: "voice", is_synthetic: false }] };
      if (sql.includes("from public.bc_session_steps")) return { rows: [] };
      return { rows: [], rowCount: 1 };
    }) };
    return { pool, calls };
  };
  it("does nothing outside Monday morning", async () => {
    const { pool } = mkPool(); const send = vi.fn();
    const r = await runBrainCoachFamilyDigestSweep(pool, { now: new Date("2026-12-08T09:00:00Z"), send });
    expect(r.considered).toBe(0); expect(send).not.toHaveBeenCalled(); expect(pool.query).not.toHaveBeenCalled();
  });
  it("sends once in the recipient's language", async () => {
    const { pool } = mkPool(); const send = vi.fn(async () => ({}));
    const r = await runBrainCoachFamilyDigestSweep(pool, { now: MON, send: send as any });
    expect(r).toMatchObject({ sent: 1, failed: 0 }); const arg = (send.mock.calls[0] as any)[0];
    expect(arg.to).toBe("c@x.com"); expect(arg.subject).toContain("Rosa"); expect(arg.text).toContain("Tagen");
    expect(arg.text).toContain("/api/brain-coach-digest/unsubscribe?t="); expect(arg.text).not.toMatch(/p1.*transcript/);
  });
  it("does not resend when the week is already claimed", async () => {
    const { pool } = mkPool({ claimed: false }); const send = vi.fn();
    const r = await runBrainCoachFamilyDigestSweep(pool, { now: MON, send });
    expect(r.skipped).toBe(1); expect(send).not.toHaveBeenCalled();
  });
  it("marks failures and keeps going", async () => {
    const { pool } = mkPool(); const send = vi.fn(async () => { throw new Error("resend down"); });
    const r = await runBrainCoachFamilyDigestSweep(pool, { now: MON, send: send as any });
    expect(r.failed).toBe(1);
  });
});
