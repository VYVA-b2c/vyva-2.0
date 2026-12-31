import { describe, expect, it } from "vitest";
import { buildFamilyDay, buildFamilyOverview, buildProgress, dayKey, safeTz, type FSession, type FStep } from "./family";

const now = new Date("2026-12-04T12:00:00Z");
const at = (daysAgo: number, hour: number) => new Date(Date.UTC(2026, 11, 4 - daysAgo, hour));
let n = 0;
const mk = (daysAgo: number, hour: number, activity = "reverse_digits", pts = 1, max = 2, finished = true) => {
  const id = `s${n++}`;
  const s: FSession = { id, startedAt: at(daysAgo, hour), completedAt: finished ? at(daysAgo, hour + 1) : null, abandoned: !finished, mode: "voice", synthetic: false };
  const st: FStep = { sessionId: id, stepIndex: 0, activityKey: activity, level: 1, seconds: 300, completed: finished, confirmedPts: pts, confirmedMax: max, awaiting: 0 };
  return { s, st };
};
const run = (rows: ReturnType<typeof mk>[], days = 30) => buildFamilyOverview(rows.map((r) => r.s), rows.map((r) => r.st), { now, days, tz: "UTC" });

describe("family overview", () => {
  it("counts days, sessions and minutes, and builds a full calendar", () => {
    const o = run([mk(0, 9), mk(0, 11), mk(2, 9)]);
    expect(o.calendar).toHaveLength(30);
    expect(o.total).toMatchObject({ sessions: 3, activeDays: 2, minutes: 15, completed: 3 });
  });
  it("streak ends today, or yesterday while today is still open", () => {
    expect(run([mk(0, 9), mk(1, 9), mk(2, 9)]).streakDays).toBe(3);
    expect(run([mk(1, 9), mk(2, 9)]).streakDays).toBe(2);
    expect(run([mk(0, 9), mk(2, 9)]).streakDays).toBe(1);
  });
  it("says 'building' until each half has enough sessions, then labels the change", () => {
    expect(run([mk(1, 9), mk(2, 9)]).trends.find((t) => t.area === "memory")!.trend).toBe("building");
    const early = [20, 21, 22].map((d) => mk(d, 9, "reverse_digits", 1, 2));
    const late = [1, 2, 3].map((d) => mk(d, 9, "reverse_digits", 2, 2));
    expect(run([...early, ...late]).trends.find((t) => t.area === "memory")!.trend).toBe("higher");
    expect(run([...late.map((r) => mk(1, 9, "reverse_digits", 1, 2)), ...early]).trends.find((t) => t.area === "memory")).toBeTruthy();
  });
  it("never treats work awaiting review as an ability signal (zero confirmed points are excluded)", () => {
    const rows = [1, 2, 3, 20, 21, 22].map((d) => mk(d, 9, "reverse_digits", 0, 0));
    expect(run(rows).trends.find((t) => t.area === "memory")!.trend).toBe("building");
  });
  it("compares with the equal window just before, and gives a weekly series per area", () => {
    const o = run([mk(0, 9), mk(1, 9), mk(20, 9), mk(21, 9), mk(40, 9), mk(41, 9), mk(42, 9)], 28);
    expect(o.previous).toMatchObject({ sessions: 3, activeDays: 3 });
    expect(o.total.sessions).toBe(4);
    expect(o.areas.find((a) => a.area === "memory")!.weekly).toHaveLength(4);
    expect(o.areas.find((a) => a.area === "memory")!.weekly.reduce((a, b) => a + b, 0)).toBe(4);
  });
  it("is empty and honest when there is nothing", () => {
    const o = run([]);
    expect(o.hasAny).toBe(false); expect(o.highlights).toEqual([]); expect(o.total.sessions).toBe(0);
  });
  it("exposes no response content, only aggregate fields", () => {
    const json = JSON.stringify(run([mk(0, 9)]));
    for (const banned of ["transcript", "answer", "raw_response", "profile_id"]) expect(json).not.toContain(banned);
  });
  it("buckets days in the viewer's time zone and rejects a bad one", () => {
    expect(dayKey(new Date("2026-12-04T23:30:00Z"), "Europe/Madrid")).toBe("2026-12-05");
    expect(safeTz("Not/AZone")).toBe("UTC");
  });
  it("day detail lists that day's sessions with activities only", () => {
    const r = mk(0, 9, "curious_minds", 0, 0);
    const d = buildFamilyDay("2026-12-04", [r.s], [r.st], "UTC");
    // Member-facing label, not the internal `growth` key (final mapping, 7 Dec 2026).
    expect(d.sessions[0]!.activities[0]).toMatchObject({ label: "Curious Minds", areaLabel: "Curiosity & Wellbeing" });
  });
});

describe("progress over time", () => {
  const week = (w: number, pts: number, per = 2) => Array.from({ length: per }, (_, i) => mk(w * 7 + i + 1, 9, "reverse_digits", pts, 4));
  const run2 = (rows: ReturnType<typeof mk>[]) => buildProgress(rows.map((r) => r.s), rows.map((r) => ({ ...r.st, language: "en-GB" })), now).find((a) => a.area === "memory")!;
  it("stays 'building' with too little data and gives no band or position", () => {
    const p = run2([...week(0, 3), ...week(1, 3), ...week(2, 3)]);
    expect(p.status).toBe("building"); expect(p.band).toBeNull(); expect(p.position).toBeNull();
  });
  it("reports a usual range and a position once there is enough comparable data", () => {
    const rows = Array.from({ length: 10 }, (_, w) => week(w, w % 2 ? 3 : 2)).flat();
    const p = run2(rows);
    expect(p.status).toBe("ready"); expect(p.band!.low).toBeLessThan(p.band!.high); expect(p.position).toBe("within");
  });
  it("places a clearly lower recent stretch below the person's own usual range", () => {
    const rows = [...Array.from({ length: 8 }, (_, w) => week(w + 4, 4)).flat(), ...Array.from({ length: 4 }, (_, w) => week(w, 1)).flat()];
    expect(run2(rows).position).toBe("below");
  });
  it("never pools touch and voice results for the same activity, level and language", () => {
    const voice = Array.from({ length: 10 }, (_, w) => week(w, 4)).flat();
    const touch = Array.from({ length: 10 }, (_, w) => week(w, 0, 1)).flat().map((r) => ({ s: { ...r.s, mode: "screen" as const }, st: r.st }));
    const p = run2([...voice, ...touch]);
    expect(p.mode).toBe("voice");
    expect(p.points.filter((x) => x.pct !== null).every((x) => x.pct === 1)).toBe(true);
    expect(run2(touch).mode).toBe("screen");
  });
  it("lists up to three lines per category, most practised first, each from its own data", () => {
    const digits = Array.from({ length: 10 }, (_, w) => week(w, 3)).flat();
    const names = Array.from({ length: 4 }, (_, w) => Array.from({ length: 1 }, () => mk(w * 7 + 1, 9, "face_name_match", 1, 4))).flat();
    const p = run2([...digits, ...names]);
    expect(p.lines.map((l) => l.activityKey)).toEqual(["reverse_digits", "face_name_match"]);
    expect(p.lines[0]!.sessions).toBe(20);
    expect(p.lines[1]!.sessions).toBe(4);
    expect(p.lines[1]!.status).toBe("building");
    expect(p.activityKey).toBe("reverse_digits");
    expect(p.lines.length).toBeLessThanOrEqual(3);
  });
  it("keeps the same activity in two languages as two lines and says which language each is", () => {
    const en = Array.from({ length: 3 }, (_, w) => mk(w * 7 + 1, 9, "reverse_digits", 3, 4));
    const de = Array.from({ length: 2 }, (_, w) => mk(w * 7 + 2, 9, "reverse_digits", 2, 4));
    const p = buildProgress([...en, ...de].map((r) => r.s), [...en.map((r) => ({ ...r.st, language: "en-GB" })), ...de.map((r) => ({ ...r.st, language: "de-DE" }))], now).find((a) => a.area === "memory")!;
    expect(p.lines.map((l) => l.language)).toEqual(["en-GB", "de-DE"]);
    expect(p.language).toBe("en-GB");
  });
  it("gives an empty category no lines", () => {
    const logic = buildProgress([], [], now).find((a) => a.area === "logic")!;
    expect(logic.lines).toEqual([]); expect(logic.status).toBe("building");
  });
  it("ignores steps without confirmed independent points", () => {
    const rows = Array.from({ length: 10 }, (_, w) => week(w, 0)).flat().map((r) => ({ s: r.s, st: { ...r.st, confirmedMax: 4, indPts: 0, indMax: 0 } }));
    expect(run2(rows).points.every((x) => x.pct === null)).toBe(true);
  });
});

describe("touch activities", () => {
  it("count toward their category in the overview", () => {
    const o = run([mk(1, 9, "number_trails", 80, 100), mk(2, 9, "category_sort", 70, 100), mk(3, 9, "face_name_match", 60, 100)]);
    expect(o.total.sessions).toBe(3);
    const areas = JSON.stringify(o);
    expect(areas).toContain("focus"); expect(areas).toContain("logic"); expect(areas).toContain("memory");
  });
});

it("separates real family activity from fixtures and participation from scores", () => {
  const demo = mk(1,9);
  demo.s.synthetic = true;
  const real = mk(2,9,"curious_minds",1,1);
  expect(run([demo,real]).total.sessions).toBe(1);
  expect(buildFamilyDay("2026-12-02",[real.s],[real.st],"UTC").sessions[0].activities[0].level).toBeNull();
  expect(buildProgress([real.s],[real.st],now).flatMap(a=>a.lines)).toHaveLength(0);
});
