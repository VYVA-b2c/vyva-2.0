import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, CalendarDays, ChevronLeft, ChevronRight, Clock, Lightbulb, Mic, Sparkles, X } from "lucide-react";
import { useNavigate, useParams } from "react-router-dom";
import { apiFetch } from "@/lib/queryClient";

type Area = "memory" | "focus" | "logic" | "growth";
interface Overview {
  generatedAt: string; days: number; synthetic: boolean; hasAny: boolean; streakDays: number; lastSessionAt: string | null; note: string;
  total: { sessions: number; activeDays: number; minutes: number; voice: number; completed: number };
  previous: { sessions: number; activeDays: number; minutes: number };
  calendar: { date: string; sessions: number; minutes: number }[];
  weeks: { start: string; sessions: number; activeDays: number; minutes: number }[];
  areas: { area: Area; label: string; sessions: number; minutes: number; weekly: number[]; activities: { key: string; label: string; sessions: number }[] }[];
  timeOfDay: { morning: number; afternoon: number; evening: number };
  trends: { area: Area; label: string; trend: "building" | "similar" | "higher" | "lower"; earlySessions: number; lateSessions: number }[];
  highlights: { id: string; text: string }[];
  progress: { area: Area; label: string; activity: string | null; level: number | null; status: "ready" | "building"; sessions: number; weeksWithData: number; points: { weekStart: string; sessions: number; pct: number | null; smooth: number | null }[]; band: { low: number; high: number } | null; position: "within" | "above" | "below" | null }[];
}
interface DayDetail { date: string; sessions: { id: string; startedAt: string; mode: string; finished: boolean; minutes: number; synthetic: boolean; activities: { key: string; label: string; areaLabel: string | null; level: number; minutes: number; done: boolean; awaitingCheck: boolean }[] }[] }

const TZ = typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : "UTC";
const AREA_COLOUR: Record<Area, string> = { memory: "#7130C7", focus: "#2E7D9A", logic: "#C7822A", growth: "#3F8F5F" };
const AREA_HINT: Record<Area, string> = { memory: "Remembering stories, numbers and words", focus: "Paying attention and keeping track", logic: "Puzzles, patterns and reasoning", growth: "Curiosity and conversation" };
const TREND_TEXT = {
  building: "Still building a picture. A few more sessions are needed.",
  similar: "Similar to the weeks before.",
  higher: "A little higher than the weeks before.",
  lower: "A little lower than the weeks before. Day-to-day changes are normal, so look at the bigger picture.",
} as const;

const compare = (now: number, before: number, unit: string, span: string) => {
  if (before === 0 && now === 0) return null;
  if (before === 0) return `Practice is picking up. There was none in the ${span} before.`;
  const d = now - before;
  if (d === 0) return `The same number of ${unit} as the ${span} before.`;
  return `${Math.abs(d)} ${Math.abs(d) === 1 ? unit.replace(/s$/, "") : unit} ${d > 0 ? "more" : "fewer"} than the ${span} before (${before}).`;
};
const starters = (o: Overview): string[] => {
  const out: string[] = [];
  const top = [...o.areas].sort((a, b) => b.sessions - a.sessions)[0];
  if (top && top.sessions >= 2) out.push(`Ask what they enjoyed in ${top.label} recently. Talking about it is a nice way to join in.`);
  if (o.streakDays >= 3) out.push(`${o.streakDays} days in a row is worth a word of encouragement.`);
  const last = o.calendar.slice(-5);
  if (o.total.sessions > 0 && last.every((d) => d.sessions === 0)) out.push("It's been a few quiet days. A friendly hello is usually enough; there is no need to mention practice.");
  const gentle = o.areas.filter((a) => a.sessions === 0).map((a) => a.label);
  if (o.total.sessions >= 6 && gentle.length) out.push(`${gentle.join(" and ")} ${gentle.length > 1 ? "haven't" : "hasn't"} come up lately. You could suggest trying a session together.`);
  if (!out.length) out.push("Ask how the sessions feel for them. Their own view matters most.");
  return out.slice(0, 3);
};

const dur = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ""}`.trim() : `${m} min`);
const dayName = (iso: string, o: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long" }) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, o);

async function getJson<T>(url: string): Promise<T> {
  const r = await apiFetch(url, { headers: { Accept: "application/json" } });
  if (!r.ok) { const e = await r.json().catch(() => ({})); throw new Error(r.status === 403 ? "You don't have access to this person's Brain Coach practice. They can turn it on in their sharing settings." : e.error ?? "Could not load"); }
  return r.json();
}

function Card({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-3xl border border-[#eadff5] bg-white p-5 shadow-sm">
      <h2 className="font-serif text-xl text-[#32183E]">{title}</h2>
      {subtitle ? <p className="mt-1 text-sm text-[#6b5a75]">{subtitle}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Stat({ icon: Icon, value, label, sub }: { icon: typeof Mic; value: string; label: string; sub?: string }) {
  return (
    <div className="rounded-3xl bg-[#F4EFFB] p-4">
      <Icon className="h-5 w-5 text-[#7130C7]" aria-hidden />
      <p className="mt-2 font-serif text-3xl text-[#24132F]">{value}</p>
      <p className="text-sm font-semibold text-[#32183E]">{label}</p>
      {sub ? <p className="text-xs text-[#6b5a75]">{sub}</p> : null}
    </div>
  );
}

function CalendarHeat({ days, selected, onPick }: { days: Overview["calendar"]; selected: string | null; onPick: (d: string) => void }) {
  const todayKey = days[days.length - 1]!.date;
  const max = Math.max(1, ...days.map((d) => d.minutes));
  const shade = (m: number, s: number) => (s === 0 ? "#F1ECF6" : `rgba(113,48,199,${0.25 + 0.75 * Math.min(m / max, 1)})`);
  const firstDow = (new Date(`${days[0]!.date}T12:00:00`).getDay() + 6) % 7; // Monday first
  const cells: (Overview["calendar"][number] | null)[] = [...Array(firstDow).fill(null), ...days];
  return (
    <div>
      <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] text-[#6b5a75]" aria-hidden>{["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <span key={i}>{d}</span>)}</div>
      <div className="mt-1 grid grid-cols-7 gap-1.5">
        {cells.map((c, i) => c ? (
          <button key={c.date} type="button" onClick={() => onPick(c.date)} aria-pressed={selected === c.date}
            aria-label={`${c.date === todayKey ? "Today, " : ""}${dayName(c.date)}: ${c.sessions ? `${c.sessions} ${c.sessions === 1 ? "session" : "sessions"}, ${dur(c.minutes)}` : "no practice"}`}
            style={{ background: shade(c.minutes, c.sessions) }}
            className={`aspect-square rounded-lg text-[11px] font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7130C7] focus-visible:ring-offset-2 ${c.sessions ? "text-white" : "text-[#8b7a95]"} ${selected === c.date ? "ring-2 ring-[#24132F]" : c.date === todayKey ? "ring-2 ring-[#C7822A]" : ""}`}>
            {new Date(`${c.date}T12:00:00`).getDate()}
          </button>) : <span key={i} />)}
      </div>
      <p className="mt-3 flex items-center gap-2 text-xs text-[#6b5a75]">
        <span className="inline-block h-3 w-3 rounded bg-[#F1ECF6]" aria-hidden /> No practice
        <span className="ml-2 inline-block h-3 w-3 rounded" style={{ background: "rgba(113,48,199,0.3)" }} aria-hidden /> A little
        <span className="ml-2 inline-block h-3 w-3 rounded" style={{ background: "rgba(113,48,199,1)" }} aria-hidden /> More time
        <span className="ml-2 inline-block h-3 w-3 rounded ring-2 ring-[#C7822A]" aria-hidden /> Today
      </p>
    </div>
  );
}

function WeeklyBars({ weeks }: { weeks: Overview["weeks"] }) {
  const max = Math.max(1, ...weeks.map((w) => w.activeDays));
  return (
    <div>
      <div className="flex h-44 items-end gap-2" role="img" aria-label={`Days practised each week: ${weeks.map((w) => `week of ${dayName(w.start, { day: "numeric", month: "short" })}, ${w.activeDays} days`).join("; ")}`}>
        {weeks.map((w) => (
          <div key={w.start} className="flex flex-1 flex-col items-center justify-end gap-1">
            <span className="text-xs font-semibold text-[#32183E]">{w.activeDays}</span>
            <div className="w-full rounded-t-xl bg-[#7130C7]" style={{ height: `${Math.max(Math.round((w.activeDays / max) * 120), w.activeDays ? 8 : 3)}px`, opacity: w.activeDays ? 1 : 0.2 }} />
            <span className="text-[10px] text-[#6b5a75]">{dayName(w.start, { day: "numeric", month: "short" })}</span>
          </div>))}
      </div>
      <p className="mt-2 text-xs text-[#6b5a75]">Number of days practised in each week (out of 7).</p>
      <details className="mt-2 text-sm"><summary className="cursor-pointer font-semibold text-[#7130C7]">View as table</summary>
        <table className="mt-2 w-full text-left text-sm"><thead><tr className="text-xs text-[#6b5a75]"><th scope="col">Week of</th><th scope="col">Days</th><th scope="col">Sessions</th><th scope="col">Time</th></tr></thead>
          <tbody>{weeks.map((w) => <tr key={w.start}><th scope="row" className="font-normal">{dayName(w.start, { day: "numeric", month: "short" })}</th><td>{w.activeDays}</td><td>{w.sessions}</td><td>{dur(w.minutes)}</td></tr>)}</tbody></table>
      </details>
    </div>
  );
}

const POSITION_TEXT = {
  within: "Recent weeks are within their own usual range.",
  above: "Recent weeks are a little above their own usual range.",
  below: "Recent weeks are a little below their own usual range. Ordinary ups and downs happen for many reasons, such as sleep, mood or a noisy room. If you are concerned, a conversation with their healthcare professional is the right next step.",
} as const;

function ProgressCard({ o }: { o: Overview }) {
  const [area, setArea] = useState<Area>(o.progress.find((p) => p.status === "ready")?.area ?? "memory");
  const p = o.progress.find((x) => x.area === area)!;
  const W = 320, H = 150, L = 34, R = 8, T = 10, B = 24;
  const x = (i: number) => L + (i * (W - L - R)) / Math.max(p.points.length - 1, 1);
  const y = (v: number) => T + (1 - v) * (H - T - B);
  const line = p.points.map((q, i) => (q.smooth === null ? null : [x(i), y(q.smooth)] as const));
  const path = line.reduce<string>((acc, pt, i) => (pt ? `${acc}${acc && line[i - 1] ? "L" : "M"}${pt[0].toFixed(1)} ${pt[1].toFixed(1)} ` : acc), "");
  const lastIdx = p.points.length - 1;
  return (
    <Card title="Progress over time" subtitle="The last 12 weeks, one area at a time. This compares them with their own usual range, never with other people.">
      <div role="tablist" aria-label="Area" className="mb-3 flex flex-wrap gap-2">
        {o.progress.map((a) => (
          <button key={a.area} role="tab" type="button" aria-selected={area === a.area} onClick={() => setArea(a.area)}
            className={`rounded-full px-3 py-1.5 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7130C7] ${area === a.area ? "text-white" : "bg-[#F4EFFB] text-[#32183E]"}`} style={area === a.area ? { background: AREA_COLOUR[a.area] } : undefined}>{a.label}</button>))}
      </div>
      {p.status === "building" ? (
        <div className="rounded-2xl bg-[#F4EFFB] p-4 text-sm">
          <p className="font-semibold">Still building a picture</p>
          <p className="mt-1 text-[#6b5a75]">A line needs several weeks of the same activity before it means anything. So far there {p.weeksWithData === 1 ? "has been 1 week" : `have been ${p.weeksWithData} weeks`} of comparable practice in this area. It will appear automatically.</p>
        </div>
      ) : (
        <>
          <p className="text-sm text-[#32183E]">{p.position ? <><span className="font-semibold">{POSITION_TEXT[p.position].split(". ")[0]!.replace(/\.$/, "")}.</span>{POSITION_TEXT[p.position].includes(". ") ? ` ${POSITION_TEXT[p.position].split(". ").slice(1).join(". ")}` : ""}</> : "Not enough recent practice to compare."}</p>
          <p className="mt-1 text-xs text-[#6b5a75]">Based on {p.activity}, level {p.level}: first attempts without help, in one language, over {p.sessions} sessions.</p>
          <svg viewBox={`0 0 ${W} ${H}`} className="mt-3 w-full" role="img" aria-label={`${p.label} weekly line over 12 weeks with their usual range shaded. ${p.position ? POSITION_TEXT[p.position] : ""}`}>
            {p.band ? <rect x={L} width={W - L - R} y={y(p.band.high)} height={Math.max(y(p.band.low) - y(p.band.high), 2)} fill={AREA_COLOUR[area]} opacity={0.14} /> : null}
            {[0, 0.5, 1].map((g) => <g key={g}><line x1={L} x2={W - R} y1={y(g)} y2={y(g)} stroke="#eadff5" /><text x={L - 6} y={y(g) + 3} textAnchor="end" fontSize="9" fill="#6b5a75">{Math.round(g * 100)}%</text></g>)}
            <path d={path} fill="none" stroke={AREA_COLOUR[area]} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
            {p.points.map((q, i) => q.pct === null ? null : <circle key={i} cx={x(i)} cy={y(q.pct)} r="3" fill="#fff" stroke={AREA_COLOUR[area]} strokeWidth="1.5" />)}
            {[0, Math.floor(lastIdx / 2), lastIdx].map((i) => <text key={i} x={x(i)} y={H - 6} textAnchor={i === 0 ? "start" : i === lastIdx ? "end" : "middle"} fontSize="9" fill="#6b5a75">{dayName(p.points[i]!.weekStart, { day: "numeric", month: "short" })}</text>)}
          </svg>
          <p className="mt-1 text-xs text-[#6b5a75]">Share of points earned each week (dots) and a 3-week smoothed line. The shaded band is their own usual range from the earlier weeks. A single week can look odd; look at the line.</p>
          <details className="mt-2 text-sm"><summary className="cursor-pointer font-semibold text-[#7130C7]">View as table</summary>
            <table className="mt-2 w-full text-left text-sm"><thead><tr className="text-xs text-[#6b5a75]"><th scope="col">Week of</th><th scope="col">Sessions</th><th scope="col">Points earned</th></tr></thead>
              <tbody>{p.points.map((q) => <tr key={q.weekStart}><th scope="row" className="font-normal">{dayName(q.weekStart, { day: "numeric", month: "short" })}</th><td>{q.sessions}</td><td>{q.pct === null ? "No data" : `${Math.round(q.pct * 100)}%`}</td></tr>)}</tbody></table>
          </details>
        </>)}
    </Card>
  );
}

function AreaList({ o }: { o: Overview }) {
  const [open, setOpen] = useState<Area | null>(null);
  const total = Math.max(1, o.areas.reduce((a, x) => a + x.sessions, 0));
  return (
    <ul className="space-y-3">
      {o.areas.map((a) => {
        const t = o.trends.find((x) => x.area === a.area)!; const isOpen = open === a.area; const pct = Math.round((a.sessions / total) * 100);
        return (
          <li key={a.area} className="rounded-2xl border border-[#eadff5]">
            <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : a.area)} className="w-full rounded-2xl p-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7130C7]">
              <div className="flex items-baseline justify-between"><span className="font-semibold text-[#32183E]">{a.label}</span><span className="text-sm text-[#6b5a75]">{a.sessions ? `${a.sessions} sessions · ${dur(a.minutes)}` : "Not practised"}</span></div>
              <p className="text-xs text-[#6b5a75]">{AREA_HINT[a.area]}</p>
              <div className="mt-2 h-3 rounded-full bg-[#F1ECF6]"><div className="h-3 rounded-full" style={{ width: `${pct}%`, background: AREA_COLOUR[a.area] }} /></div>
              <div className="mt-2 flex items-end justify-between gap-3">
                <p className="text-xs text-[#6b5a75]">{pct}% of sessions</p>
                <div className="flex h-6 items-end gap-0.5" role="img" aria-label={`Sessions per week: ${a.weekly.join(", ")}`}>
                  {a.weekly.map((n, i) => <span key={i} className="w-2 rounded-sm" style={{ height: `${Math.max(Math.round((n / Math.max(1, ...a.weekly)) * 24), n ? 4 : 2)}px`, background: AREA_COLOUR[a.area], opacity: n ? 1 : 0.25 }} />)}
                </div>
              </div>
            </button>
            {isOpen ? (
              <div className="border-t border-[#eadff5] p-3 text-sm">
                <p className="text-[#32183E]">{a.sessions ? TREND_TEXT[t.trend] : "No sessions in this period."}</p>
                {a.activities.length ? <ul className="mt-2 list-disc pl-5 text-[#6b5a75]">{a.activities.map((x) => <li key={x.key}>{x.label}: {x.sessions} {x.sessions === 1 ? "session" : "sessions"}</li>)}</ul> : null}
              </div>) : null}
          </li>);
      })}
    </ul>
  );
}

function TimeOfDay({ t }: { t: Overview["timeOfDay"] }) {
  const total = Math.max(1, t.morning + t.afternoon + t.evening);
  const rows = [["Morning", t.morning, "before noon"], ["Afternoon", t.afternoon, "12 to 6 pm"], ["Evening", t.evening, "after 6 pm"]] as const;
  return (
    <ul className="space-y-2">
      {rows.map(([l, n, h]) => (
        <li key={l}><div className="flex justify-between text-sm"><span className="font-semibold text-[#32183E]">{l} <span className="font-normal text-[#6b5a75]">({h})</span></span><span className="text-[#6b5a75]">{n} {n === 1 ? "session" : "sessions"}</span></div>
          <div className="mt-1 h-3 rounded-full bg-[#F1ECF6]"><div className="h-3 rounded-full bg-[#7130C7]" style={{ width: `${(n / total) * 100}%` }} /></div></li>))}
    </ul>
  );
}

function DayPanel({ profileId, date, onClose, neighbours, onGo }: { profileId: string; date: string; onClose: () => void; neighbours: { prev: string | null; next: string | null }; onGo: (d: string) => void }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    ref.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "nearest" });
    ref.current?.querySelector<HTMLElement>("h2")?.focus();
  }, [date]);
  const q = useQuery({ queryKey: ["voice-day", profileId, date], queryFn: () => getJson<DayDetail>(`/api/caregiver/brain-coach/${encodeURIComponent(profileId)}/voice-practice/day/${date}?tz=${encodeURIComponent(TZ)}`) });
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section ref={ref} aria-labelledby="day-h" className="scroll-mt-20 rounded-3xl border-2 border-[#7130C7] bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between"><h2 id="day-h" tabIndex={-1} className="font-serif text-xl text-[#32183E] focus:outline-none">{dayName(date)}</h2>
        <button type="button" onClick={onClose} aria-label="Close day details" className="rounded-full p-1 text-[#6b5a75] hover:bg-[#F4EFFB] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7130C7]"><X className="h-5 w-5" /></button></div>
      <div className="mt-2 flex gap-2">
        <button type="button" disabled={!neighbours.prev} onClick={() => neighbours.prev && onGo(neighbours.prev)} className="inline-flex items-center gap-1 rounded-full border border-[#eadff5] px-3 py-1.5 text-sm font-semibold text-[#7130C7] disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7130C7]"><ChevronLeft className="h-4 w-4" aria-hidden />Earlier day</button>
        <button type="button" disabled={!neighbours.next} onClick={() => neighbours.next && onGo(neighbours.next)} className="inline-flex items-center gap-1 rounded-full border border-[#eadff5] px-3 py-1.5 text-sm font-semibold text-[#7130C7] disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7130C7]">Later day<ChevronRight className="h-4 w-4" aria-hidden /></button>
      </div>
      {q.isLoading ? <p className="mt-3 text-sm">Loading…</p> : q.isError ? <p role="alert" className="mt-3 text-sm text-red-800">{(q.error as Error).message}</p> : q.data && q.data.sessions.length === 0 ? <p className="mt-3 text-sm text-[#6b5a75]">No practice on this day. That's perfectly fine; rest days happen.</p> : (
        <ul className="mt-3 space-y-3">
          {q.data?.sessions.map((s) => {
            const isOpen = open === s.id;
            return (
              <li key={s.id} className="rounded-2xl bg-[#F7F3F9] p-3">
                <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : s.id)} className="w-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7130C7]">
                  <p className="font-semibold text-[#32183E]">{new Date(s.startedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · {s.mode === "voice" ? "By voice" : "On screen"} · {dur(s.minutes)}</p>
                  <p className="text-sm text-[#6b5a75]">{s.finished ? "Finished" : "Stopped early"} · {s.activities.length} {s.activities.length === 1 ? "activity" : "activities"}{s.synthetic ? " · demonstration data" : ""}</p>
                </button>
                {isOpen ? <ul className="mt-2 space-y-1 border-t border-[#eadff5] pt-2 text-sm">
                  {s.activities.map((a, i) => <li key={i} className="flex justify-between gap-2"><span><span className="font-semibold text-[#32183E]">{a.label}</span> <span className="text-[#6b5a75]">· {a.areaLabel} · level {a.level}</span></span><span className="text-[#6b5a75]">{a.done ? dur(Math.max(a.minutes, 1)) : "Not finished"}{a.awaitingCheck ? " · being checked" : ""}</span></li>)}
                </ul> : null}
              </li>);
          })}
        </ul>)}
    </section>
  );
}

export default function CaregiverVoicePracticePage() {
  const { profileId = "me" } = useParams();
  const navigate = useNavigate();
  const [days, setDays] = useState<14 | 28 | 84>(28);
  const [day, setDay] = useState<string | null>(null);
  const q = useQuery({ queryKey: ["voice-overview", profileId, days], queryFn: () => getJson<Overview>(`/api/caregiver/brain-coach/${encodeURIComponent(profileId)}/voice-practice?days=${days}&tz=${encodeURIComponent(TZ)}`), staleTime: 30_000 });
  const o = q.data;
  const headline = useMemo(() => !o ? "" : o.total.sessions === 0 ? `No practice in the last ${o.days / 7} weeks.` : `Practised on ${o.total.activeDays} of the last ${o.days} days.`, [o]);
  const span = o ? `${o.days / 7} weeks` : "";
  const sub = o ? compare(o.total.activeDays, o.previous.activeDays, "days", span) : null;
  const practised = useMemo(() => (o ? o.calendar.filter((d) => d.sessions > 0).map((d) => d.date) : []), [o]);
  const neighbours = { prev: day ? [...practised].reverse().find((d) => d < day) ?? null : null, next: day ? practised.find((d) => d > day) ?? null : null };

  return (
    <main className="min-h-screen bg-[#F7F3F9] px-4 py-6 text-[#32183E] sm:px-6">
      <div className="mx-auto max-w-3xl space-y-4">
        <button type="button" onClick={() => navigate("/caregiver")} className="inline-flex items-center gap-2 rounded-full px-2 py-1 text-sm font-semibold text-[#7130C7] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7130C7]"><ArrowLeft className="h-4 w-4" aria-hidden /> Back to dashboard</button>
        <header>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#7130C7]">Brain Coach</p>
          <h1 className="mt-1 font-serif text-3xl sm:text-4xl">Practice at a glance</h1>
          {o ? <div aria-live="polite"><p className="mt-2 text-lg font-semibold">{headline}</p>{sub ? <p className="text-sm text-[#6b5a75]">{sub}</p> : null}</div> : null}
          <div role="group" aria-label="Time period" className="sticky top-2 z-10 mt-3 inline-flex rounded-full bg-white p-1 shadow-md">
            {([14, 28, 84] as const).map((d) => <button key={d} type="button" aria-pressed={days === d} onClick={() => { setDays(d); setDay(null); }} className={`rounded-full px-4 py-1.5 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7130C7] ${days === d ? "bg-[#7130C7] text-white" : "text-[#32183E]"}`}>{d === 14 ? "2 weeks" : d === 28 ? "4 weeks" : "12 weeks"}</button>)}
          </div>
        </header>

        {q.isLoading ? <div aria-busy="true" aria-label="Loading practice" className="space-y-3 motion-safe:animate-pulse">{[0, 1, 2].map((i) => <div key={i} className="h-40 rounded-3xl bg-white/70" />)}</div> : q.isError ? <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{(q.error as Error).message}</p> : o && !o.hasAny ? (
          <Card title="No voice practice yet"><p className="text-[#6b5a75]">Once they start a Brain Coach voice session, their practice will appear here. There is nothing wrong; it simply hasn't started.</p></Card>
        ) : o ? (
          <>
            {o.synthetic ? <p role="note" className="rounded-2xl border border-fuchsia-300 bg-fuchsia-50 p-3 text-sm font-semibold text-fuchsia-900">This is demonstration data, not a real person's practice.</p> : null}
            <div className="grid grid-cols-3 gap-3">
              <Stat icon={CalendarDays} value={`${o.total.activeDays}`} label="days practised" sub={`of ${o.days}`} />
              <Stat icon={Mic} value={`${o.total.sessions}`} label="sessions" sub={`${o.total.completed} finished`} />
              <Stat icon={Clock} value={o.total.minutes >= 60 ? `${Math.floor(o.total.minutes / 60)}h ${o.total.minutes % 60}m` : `${o.total.minutes}m`} label="time spent" />
            </div>
            {o.highlights.length ? <ul className="flex flex-wrap gap-2" aria-label="Highlights">{o.highlights.map((h) => <li key={h.id} className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-sm font-semibold shadow-sm"><Sparkles className="h-4 w-4 text-[#7130C7]" aria-hidden />{h.text}</li>)}</ul> : null}

            <Card title="Every day at a glance" subtitle="Darker means more time spent. Tap a day to see what happened."><CalendarHeat days={o.calendar} selected={day} onPick={(d) => setDay(day === d ? null : d)} /></Card>
            {day ? <DayPanel profileId={profileId} date={day} onClose={() => setDay(null)} neighbours={neighbours} onGo={setDay} /> : null}
            <Card title="Week by week" subtitle="Is practice becoming a habit?"><WeeklyBars weeks={o.weeks} /></Card>
            <ProgressCard o={o} />
            <Card title="What they practise" subtitle="Tap an area to see the activities and how it is going."><AreaList o={o} /></Card>
            <Card title="Ways to join in" subtitle="Ideas, not instructions. You know them best."><ul className="space-y-3">{starters(o).map((t, i) => <li key={i} className="flex gap-3 text-sm"><Lightbulb className="mt-0.5 h-5 w-5 shrink-0 text-[#C7822A]" aria-hidden /><span>{t}</span></li>)}</ul></Card>
            <Card title="When they practise" subtitle="Sessions by time of day."><TimeOfDay t={o.timeOfDay} /></Card>
            <p className="px-1 text-xs text-[#6b5a75]">{o.note} Changes from one day to the next are normal. Look at the bigger picture over several weeks.</p>
          </>) : null}
      </div>
    </main>
  );
}
