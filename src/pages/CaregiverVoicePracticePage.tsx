import "./caregiver.css";
import { useAuth } from "@/contexts/AuthContext";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, CalendarDays, ChevronLeft, ChevronRight, Clock, Lightbulb, Mic, Sparkles, X } from "lucide-react";
import { useLanguage } from "@/i18n";
import { useNavigate, useParams } from "react-router-dom";
import { apiFetch } from "@/lib/queryClient";

type Area = "memory" | "focus" | "logic" | "growth";
type Part = "morning" | "afternoon" | "evening";
interface Overview {
  generatedAt: string; days: number; synthetic: boolean; hasAny: boolean; streakDays: number; lastSessionAt: string | null;
  person?: { firstName: string | null };
  total: { sessions: number; activeDays: number; minutes: number; voice: number; completed: number };
  previous: { sessions: number; activeDays: number; minutes: number };
  calendar: { date: string; sessions: number; minutes: number }[];
  weeks: { start: string; sessions: number; activeDays: number; minutes: number }[];
  areas: { area: Area; label: string; sessions: number; minutes: number; weekly: number[]; activities: { key: string; label: string; sessions: number }[] }[];
  timeOfDay: Record<Part, number>;
  trends: { area: Area; label: string; trend: "building" | "similar" | "higher" | "lower"; earlySessions: number; lateSessions: number }[];
  highlights: { id: "streak" | "tod" | "area" | "finish"; n?: number; of?: number; part?: Part; area?: Area }[];
  progress: { area: Area; label: string; activity: string | null; activityKey: string | null; level: number | null; mode: "voice" | "screen" | null; language: string | null; status: "ready" | "building"; sessions: number; weeksWithData: number; points: { weekStart: string; sessions: number; pct: number | null; smooth: number | null }[]; band: { low: number; high: number } | null; position: "within" | "above" | "below" | null; lines: { activity: string | null; activityKey: string | null; level: number | null; mode: "voice" | "screen" | null; language: string | null; status: "ready" | "building"; sessions: number; weeksWithData: number; points: { weekStart: string; sessions: number; pct: number | null; smooth: number | null }[]; band: { low: number; high: number } | null; position: "within" | "above" | "below" | null }[] }[];
}
interface DayDetail { date: string; sessions: { id: string; startedAt: string; mode: string; finished: boolean; minutes: number; synthetic: boolean; activities: { key: string; label: string; area: Area | null; level: number | null; minutes: number; done: boolean; awaitingCheck: boolean }[] }[] }

const TZ = typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : "UTC";
const AREA_COLOUR: Record<Area, string> = { memory: "#7130C7", focus: "#2E7D9A", logic: "#C7822A", growth: "#3F8F5F" };
const camel = (k: string) => k.replace(/(^|_)(\w)/g, (_, __, c: string) => c.toUpperCase());
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const dur = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ""}`.trim() : `${m} min`);

/** Translation + date helpers bound to the app's central language. Plurals use _one / _other keys. */
function useCopy() {
  const { t, language: lng } = useLanguage();
  const v = (k: string, o?: Record<string, string | number | null | undefined>) => {
    const key = o && typeof o.count === "number" ? `${k}_${o.count === 1 ? "one" : "other"}` : k;
    return t(`voicePractice.${key}`, key, o);
  };
  const date = (iso: string, o: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long" }) => new Date(`${iso}T12:00:00`).toLocaleDateString(lng, o);
  const time = (iso: string) => new Date(iso).toLocaleTimeString(lng, { hour: "2-digit", minute: "2-digit" });
  const act = (key: string, fallback: string) => t(`voicePractice.act${camel(key)}`, fallback);
  return { v, date, time, act, lng };
}

async function getJson<T>(url: string, accessMsg: string, loadMsg: string): Promise<T> {
  const r = await apiFetch(url, { headers: { Accept: "application/json" } });
  if (!r.ok) { const e = await r.json().catch(() => ({})); throw new Error(r.status === 403 ? accessMsg : e.error ?? loadMsg); }
  return r.json();
}

function Card({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-3xl border border-[#eadff5] bg-white p-5 shadow-sm">
      <h2 className="font-body font-bold text-xl text-[#32183E]">{title}</h2>
      {subtitle ? <p className="mt-1 text-sm text-[#6b5a75]">{subtitle}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Stat({ icon: Icon, value, label, sub }: { icon: typeof Mic; value: string; label: string; sub?: string }) {
  return (
    <div className="rounded-3xl bg-[#F4EFFB] p-4">
      <Icon className="h-5 w-5 text-[#7130C7]" aria-hidden />
      <p className="mt-2 font-body font-bold text-3xl text-[#24132F]">{value}</p>
      <p className="text-sm font-semibold text-[#32183E]">{label}</p>
      {sub ? <p className="text-xs text-[#6b5a75]">{sub}</p> : null}
    </div>
  );
}

function CalendarHeat({ days, selected, onPick }: { days: Overview["calendar"]; selected: string | null; onPick: (d: string) => void }) {
  const { v, date, lng } = useCopy();
  const todayKey = days[days.length - 1]!.date;
  const max = Math.max(1, ...days.map((d) => d.minutes));
  const shade = (m: number, s: number) => (s === 0 ? "#F1ECF6" : `rgba(113,48,199,${0.25 + 0.75 * Math.min(m / max, 1)})`);
  const firstDow = (new Date(`${days[0]!.date}T12:00:00`).getDay() + 6) % 7; // Monday first
  const cells: (Overview["calendar"][number] | null)[] = [...Array(firstDow).fill(null), ...days];
  const monday = new Date("2024-01-01T12:00:00"); // a Monday, only used for localized weekday initials
  const initials = Array.from({ length: 7 }, (_, i) => new Date(monday.getTime() + i * 86_400_000).toLocaleDateString(lng, { weekday: "narrow" }));
  return (
    <div>
      <div className="grid grid-cols-7 gap-2 text-center text-[11px] text-[#6b5a75]" aria-hidden>{initials.map((d, i) => <span key={i}>{d}</span>)}</div>
      <div className="mt-1 grid grid-cols-7 gap-2">
        {cells.map((c, i) => c ? (
          <button key={c.date} type="button" onClick={() => onPick(c.date)} aria-pressed={selected === c.date}
            aria-label={`${c.date === todayKey ? v("calTodayPrefix") : ""}${c.sessions ? v("calAria", { date: date(c.date), count: c.sessions, time: dur(c.minutes) }) : v("calAriaNone", { date: date(c.date) })}`}
            style={{ background: shade(c.minutes, c.sessions) }}
            className={`flex aspect-square min-h-[44px] items-center justify-center rounded-xl text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7130C7] focus-visible:ring-offset-2 ${c.sessions ? "text-white" : "text-[#6b5a75]"} ${selected === c.date ? "ring-2 ring-[#24132F]" : c.date === todayKey ? "ring-2 ring-[#C7822A]" : ""}`}>
            {new Date(`${c.date}T12:00:00`).getDate()}
          </button>) : <span key={i} />)}
      </div>
      <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#6b5a75]">
        <span className="inline-flex items-center gap-1"><span className="inline-block h-3 w-3 rounded bg-[#F1ECF6]" aria-hidden />{v("calNone")}</span>
        <span className="inline-flex items-center gap-1"><span className="inline-block h-3 w-3 rounded" style={{ background: "rgba(113,48,199,0.3)" }} aria-hidden />{v("calLittle")}</span>
        <span className="inline-flex items-center gap-1"><span className="inline-block h-3 w-3 rounded" style={{ background: "rgba(113,48,199,1)" }} aria-hidden />{v("calMore")}</span>
        <span className="inline-flex items-center gap-1"><span className="inline-block h-3 w-3 rounded ring-2 ring-[#C7822A]" aria-hidden />{v("calToday")}</span>
      </p>
    </div>
  );
}

function WeeklyBars({ weeks }: { weeks: Overview["weeks"] }) {
  const { v, date } = useCopy();
  const max = Math.max(1, ...weeks.map((w) => w.activeDays));
  const short = (d: string) => date(d, { day: "numeric", month: "short" });
  return (
    <div>
      <div className="flex h-44 items-end gap-2" role="img" aria-label={v("weekAria", { list: weeks.map((w) => v("weekAriaItem", { date: short(w.start), n: w.activeDays })).join("; ") })}>
        {weeks.map((w) => (
          <div key={w.start} className="flex flex-1 flex-col items-center justify-end gap-1">
            <span className="text-xs font-semibold text-[#32183E]">{w.activeDays}</span>
            <div className="w-full rounded-t-xl bg-[#7130C7]" style={{ height: `${Math.max(Math.round((w.activeDays / max) * 120), w.activeDays ? 8 : 3)}px`, opacity: w.activeDays ? 1 : 0.2 }} />
            <span className="text-[10px] text-[#6b5a75]">{short(w.start)}</span>
          </div>))}
      </div>
      <p className="mt-2 text-xs text-[#6b5a75]">{v("weekCaption")}</p>
      <details className="mt-2 text-sm"><summary className="cursor-pointer font-semibold text-[#7130C7]">{v("table")}</summary>
        <table className="mt-2 w-full text-left text-sm"><thead><tr className="text-xs text-[#6b5a75]"><th scope="col">{v("weekOf")}</th><th scope="col">{v("days")}</th><th scope="col">{v("sessions")}</th><th scope="col">{v("time")}</th></tr></thead>
          <tbody>{weeks.map((w) => <tr key={w.start}><th scope="row" className="font-normal">{short(w.start)}</th><td>{w.activeDays}</td><td>{w.sessions}</td><td>{dur(w.minutes)}</td></tr>)}</tbody></table>
      </details>
    </div>
  );
}

function ProgressCard({ o }: { o: Overview }) {
  const { v, date, act } = useCopy();
  const [area, setArea] = useState<Area>(o.progress.find((p) => p.status === "ready")?.area ?? "memory");
  const [lineIdx, setLineIdx] = useState(0);
  const areaData = o.progress.find((x) => x.area === area) ?? o.progress[0];
  if (!areaData) return null;
  const p = areaData.lines[lineIdx] ?? areaData;
  const W = 320, H = 150, L = 34, R = 8, T = 10, B = 24;
  const x = (i: number) => L + (i * (W - L - R)) / Math.max(p.points.length - 1, 1);
  const y = (n: number) => T + (1 - n) * (H - T - B);
  const line = p.points.map((q, i) => (q.smooth === null ? null : [x(i), y(q.smooth)] as const));
  const path = line.reduce<string>((acc, pt, i) => (pt ? `${acc}${acc && line[i - 1] ? "L" : "M"}${pt[0].toFixed(1)} ${pt[1].toFixed(1)} ` : acc), "");
  const lastIdx = p.points.length - 1;
  const short = (d: string) => date(d, { day: "numeric", month: "short" });
  const position = p.position === "below" ? `${v("posBelow")} ${v("posBelowMore")}` : p.position === "above" ? v("posAbove") : p.position === "within" ? v("posWithin") : v("progNotEnough");
  const first = p.position === "below" ? v("posBelow") : position;
  return (
    <Card title={v("progTitle")} subtitle={v("progSub")}>
      <div role="tablist" aria-label={v("progArea")} className="mb-3 flex flex-wrap gap-2">
        {o.progress.map((a) => (
          <button key={a.area} role="tab" type="button" aria-selected={area === a.area} onClick={() => { setArea(a.area); setLineIdx(0); }}
            className={`min-h-[44px] rounded-full px-4 py-2 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7130C7] ${area === a.area ? "text-white" : "bg-[#F4EFFB] text-[#32183E]"}`} style={area === a.area ? { background: AREA_COLOUR[a.area] } : undefined}>{v(a.area)}</button>))}
      </div>
      {areaData.lines.length > 1 ? (
        <div role="tablist" aria-label={v("progLines")} className="mb-3 flex flex-wrap gap-2">
          {areaData.lines.map((l, i) => (
            <button key={`${l.activityKey}-${l.level}-${l.mode}-${l.language}`} role="tab" type="button" aria-selected={p === l} onClick={() => setLineIdx(i)}
              className={`min-h-[44px] rounded-full border px-3 py-2 text-xs font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7130C7] ${p === l ? "border-[#7130C7] bg-[#F4EFFB] text-[#32183E]" : "border-[#eadff5] text-[#6b5a75]"}`}>
              {l.activity ? act(l.activityKey ?? "", l.activity) : ""} · {v("level", { n: l.level })}{l.mode ? ` · ${v(l.mode === "voice" ? "progModeVoiceShort" : "progModeTouchShort")}` : ""}
            </button>))}
        </div>) : null}
      {p.status === "building" ? (
        <div className="rounded-2xl bg-[#F4EFFB] p-4 text-sm">
          <p className="font-semibold">{v("progBuildingTitle")}</p>
          <p className="mt-1 text-[#6b5a75]">{v("progBuilding", { count: p.weeksWithData })}</p>
        </div>
      ) : (
        <>
          <p className="text-sm text-[#32183E]"><span className="font-semibold">{first}</span>{p.position === "below" ? ` ${v("posBelowMore")}` : ""}</p>
          <p className="mt-1 text-xs text-[#6b5a75]">{v("progBasis", { activity: p.activity ? act(p.activityKey ?? "", p.activity) : "", level: p.level, n: p.sessions })}{p.mode ? ` (${v(p.mode === "voice" ? "progModeVoice" : "progModeTouch")}${p.language ? `, ${p.language.toUpperCase()}` : ""})` : ""}</p>
          <svg viewBox={`0 0 ${W} ${H}`} className="mt-3 w-full" role="img" aria-label={v("progChartAria", { area: v(area), position })}>
            {p.band ? <rect x={L} width={W - L - R} y={y(p.band.high)} height={Math.max(y(p.band.low) - y(p.band.high), 2)} fill={AREA_COLOUR[area]} opacity={0.14} /> : null}
            {[0, 0.5, 1].map((g) => <g key={g}><line x1={L} x2={W - R} y1={y(g)} y2={y(g)} stroke="#eadff5" /><text x={L - 6} y={y(g) + 3} textAnchor="end" fontSize="9" fill="#6b5a75">{Math.round(g * 100)}%</text></g>)}
            <path d={path} fill="none" stroke={AREA_COLOUR[area]} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
            {p.points.map((q, i) => q.pct === null ? null : <circle key={i} cx={x(i)} cy={y(q.pct)} r="3" fill="#fff" stroke={AREA_COLOUR[area]} strokeWidth="1.5" />)}
            {[0, Math.floor(lastIdx / 2), lastIdx].map((i) => <text key={i} x={x(i)} y={H - 6} textAnchor={i === 0 ? "start" : i === lastIdx ? "end" : "middle"} fontSize="9" fill="#6b5a75">{short(p.points[i]!.weekStart)}</text>)}
          </svg>
          <p className="mt-1 text-xs text-[#6b5a75]">{v("progCaption")}</p>
          <details className="mt-2 text-sm"><summary className="cursor-pointer font-semibold text-[#7130C7]">{v("table")}</summary>
            <table className="mt-2 w-full text-left text-sm"><thead><tr className="text-xs text-[#6b5a75]"><th scope="col">{v("weekOf")}</th><th scope="col">{v("sessions")}</th><th scope="col">{v("pointsEarned")}</th></tr></thead>
              <tbody>{p.points.map((q) => <tr key={q.weekStart}><th scope="row" className="font-normal">{short(q.weekStart)}</th><td>{q.sessions}</td><td>{q.pct === null ? v("noData") : `${Math.round(q.pct * 100)}%`}</td></tr>)}</tbody></table>
          </details>
        </>)}
    </Card>
  );
}

function AreaList({ o }: { o: Overview }) {
  const { v, act } = useCopy();
  const [open, setOpen] = useState<Area | null>(null);
  const total = Math.max(1, o.areas.reduce((a, x) => a + x.sessions, 0));
  return (
    <ul className="space-y-3">
      {o.areas.map((a) => {
        const t = o.trends.find((x) => x.area === a.area)!; const isOpen = open === a.area; const pct = Math.round((a.sessions / total) * 100);
        return (
          <li key={a.area} className="rounded-2xl border border-[#eadff5]">
            <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : a.area)} className="min-h-[44px] w-full rounded-2xl p-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7130C7]">
              <div className="flex items-baseline justify-between gap-2"><span className="font-semibold text-[#32183E]">{v(a.area)}</span><span className="text-right text-sm text-[#6b5a75]">{a.sessions ? v("sessionsMin", { count: a.sessions, time: dur(a.minutes) }) : v("notPractised")}</span></div>
              <p className="text-xs text-[#6b5a75]">{v(`hint${cap(a.area)}`)}</p>
              <div className="mt-2 h-3 rounded-full bg-[#F1ECF6]"><div className="h-3 rounded-full" style={{ width: `${pct}%`, background: AREA_COLOUR[a.area] }} /></div>
              <div className="mt-2 flex items-end justify-between gap-3">
                <p className="text-xs text-[#6b5a75]">{v("pct", { n: pct })}</p>
                <div className="flex h-6 items-end gap-0.5" role="img" aria-label={v("sparkAria", { list: a.weekly.join(", ") })}>
                  {a.weekly.map((n, i) => <span key={i} className="w-2 rounded-sm" style={{ height: `${Math.max(Math.round((n / Math.max(1, ...a.weekly)) * 24), n ? 4 : 2)}px`, background: AREA_COLOUR[a.area], opacity: n ? 1 : 0.25 }} />)}
                </div>
              </div>
            </button>
            {isOpen ? (
              <div className="border-t border-[#eadff5] p-3 text-sm">
                <p className="text-[#32183E]">{a.sessions ? v(`trend${cap(t.trend)}`) : v("noneInPeriod")}</p>
                {a.activities.length ? <ul className="mt-2 list-disc pl-5 text-[#6b5a75]">{a.activities.map((x) => <li key={x.key}>{v("actSessions", { label: act(x.key, x.label), count: x.sessions })}</li>)}</ul> : null}
              </div>) : null}
          </li>);
      })}
    </ul>
  );
}

function TimeOfDay({ t }: { t: Overview["timeOfDay"] }) {
  const { v } = useCopy();
  const total = Math.max(1, t.morning + t.afternoon + t.evening);
  return (
    <ul className="space-y-2">
      {(["morning", "afternoon", "evening"] as const).map((k) => (
        <li key={k}><div className="flex justify-between gap-2 text-sm"><span className="font-semibold text-[#32183E]">{v(k)} <span className="font-normal text-[#6b5a75]">({v(`${k}Hours`)})</span></span><span className="text-[#6b5a75]">{v("todCount", { count: t[k] })}</span></div>
          <div className="mt-1 h-3 rounded-full bg-[#F1ECF6]"><div className="h-3 rounded-full bg-[#7130C7]" style={{ width: `${(t[k] / total) * 100}%` }} /></div></li>))}
    </ul>
  );
}

function DayPanel({ profileId, date, onClose, neighbours, onGo }: { profileId: string; date: string; onClose: () => void; neighbours: { prev: string | null; next: string | null }; onGo: (d: string) => void }) {
  const { v, date: fmt, time, act } = useCopy();
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    ref.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "nearest" });
    ref.current?.querySelector<HTMLElement>("h2")?.focus();
  }, [date]);
  const { user } = useAuth();
  const q = useQuery({ queryKey: ["voice-day", user?.id, user?.activeProfileId, profileId, date], queryFn: () => getJson<DayDetail>(`/api/caregiver/brain-coach/${encodeURIComponent(profileId)}/voice-practice/day/${date}?tz=${encodeURIComponent(TZ)}`, v("errAccess"), v("errLoad")) });
  const [open, setOpen] = useState<string | null>(null);
  const btn = "inline-flex min-h-[44px] items-center gap-1 rounded-full border border-[#eadff5] px-4 py-2 text-sm font-semibold text-[#7130C7] disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7130C7]";
  return (
    <section ref={ref} aria-labelledby="day-h" className="scroll-mt-20 rounded-3xl border-2 border-[#7130C7] bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between"><h2 id="day-h" tabIndex={-1} className="font-body font-bold text-xl text-[#32183E] focus:outline-none">{cap(fmt(date))}</h2>
        <button type="button" onClick={onClose} aria-label={v("dayClose")} className="flex h-11 w-11 items-center justify-center rounded-full text-[#6b5a75] hover:bg-[#F4EFFB] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7130C7]"><X className="h-5 w-5" /></button></div>
      <div className="mt-2 flex gap-2">
        <button type="button" disabled={!neighbours.prev} onClick={() => neighbours.prev && onGo(neighbours.prev)} className={btn}><ChevronLeft className="h-4 w-4" aria-hidden />{v("dayEarlier")}</button>
        <button type="button" disabled={!neighbours.next} onClick={() => neighbours.next && onGo(neighbours.next)} className={btn}>{v("dayLater")}<ChevronRight className="h-4 w-4" aria-hidden /></button>
      </div>
      {q.isLoading ? <p className="mt-3 text-sm">{v("loading")}</p> : q.isError ? <p role="alert" className="mt-3 text-sm text-red-800">{(q.error as Error).message}</p> : q.data && q.data.sessions.length === 0 ? <p className="mt-3 text-sm text-[#6b5a75]">{v("dayNone")}</p> : (
        <ul className="mt-3 space-y-3">
          {q.data?.sessions.map((s) => {
            const isOpen = open === s.id;
            return (
              <li key={s.id} className="rounded-2xl bg-[#F7F3F9] p-3">
                <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : s.id)} className="min-h-[44px] w-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7130C7]">
                  <p className="font-semibold text-[#32183E]">{time(s.startedAt)} · {s.mode === "voice" ? v("byVoice") : v("onScreen")} · {dur(s.minutes)}</p>
                  <p className="text-sm text-[#6b5a75]">{s.finished ? v("finished") : v("stoppedEarly")} · {v("activities", { count: s.activities.length })}{s.synthetic ? ` · ${v("demoShort")}` : ""}</p>
                </button>
                {isOpen ? <ul className="mt-2 space-y-1 border-t border-[#eadff5] pt-2 text-sm">
                  {s.activities.map((a, i) => <li key={i} className="flex justify-between gap-2"><span><span className="font-semibold text-[#32183E]">{act(a.key, a.label)}</span> <span className="text-[#6b5a75]">· {a.area ? v(a.area) : ""}{a.level != null && <> · {v("level", { n: a.level })}</>}</span></span><span className="shrink-0 text-right text-[#6b5a75]">{a.done ? dur(Math.max(a.minutes, 1)) : v("notFinished")}{a.awaitingCheck ? ` · ${v("beingChecked")}` : ""}</span></li>)}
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
  const { v, act } = useCopy();
  const [days, setDays] = useState<14 | 28 | 84>(28);
  const [day, setDay] = useState<string | null>(null);
  const { user } = useAuth();
  const q = useQuery({ queryKey: ["voice-overview", user?.id, user?.activeProfileId, profileId, days], queryFn: () => getJson<Overview>(`/api/caregiver/brain-coach/${encodeURIComponent(profileId)}/voice-practice?days=${days}&tz=${encodeURIComponent(TZ)}`, v("errAccess"), v("errLoad")), staleTime: 30_000 });
  const o = q.data;
  const weeks = o ? o.days / 7 : 0;
  const sub = useMemo(() => {
    if (!o || (o.total.activeDays === 0 && o.previous.activeDays === 0)) return null;
    if (o.previous.activeDays === 0) return v("compareFirst", { weeks });
    const d = o.total.activeDays - o.previous.activeDays;
    if (d === 0) return v("compareSame", { weeks });
    return v(d > 0 ? "compareMore" : "compareFewer", { count: Math.abs(d), weeks, before: o.previous.activeDays });
  }, [o, v, weeks]);
  const practised = useMemo(() => (o ? o.calendar.filter((d) => d.sessions > 0).map((d) => d.date) : []), [o]);
  const neighbours = { prev: day ? [...practised].reverse().find((d) => d < day) ?? null : null, next: day ? practised.find((d) => d > day) ?? null : null };
  const name = o?.person?.firstName;

  const hl = (h: Overview["highlights"][number]) =>
    h.id === "streak" ? v("hlStreak", { n: h.n }) : h.id === "tod" ? v("hlTod", { part: v(`part${cap(h.part!)}`) }) : h.id === "area" ? v("hlArea", { area: v(h.area!) }) : v("hlFinish", { n: h.n, total: h.of });
  const joins = (o: Overview): string[] => {
    const out: string[] = [];
    const top = [...o.areas].sort((a, b) => b.sessions - a.sessions)[0];
    if (top && top.sessions >= 2) out.push(v("joinTop", { area: v(top.area) }));
    if (o.streakDays >= 3) out.push(v("joinStreak", { n: o.streakDays }));
    if (o.total.sessions > 0 && o.calendar.slice(-5).every((d) => d.sessions === 0)) out.push(v("joinQuiet"));
    const gentle = o.areas.filter((a) => a.sessions === 0).map((a) => v(a.area));
    if (o.total.sessions >= 6 && gentle.length) out.push(v("joinGentle", { areas: gentle.join(" · "), count: gentle.length }));
    if (!out.length) out.push(v("joinDefault"));
    return out.slice(0, 3);
  };
  void act;

  return (
    <main className="cg-voice min-h-screen bg-white px-4 py-6 text-[#32183E] sm:px-6">
      <div className="mx-auto max-w-2xl space-y-4">
        <button type="button" onClick={() => navigate("/caregiver")} className="inline-flex min-h-[44px] items-center gap-2 rounded-full px-2 py-1 text-sm font-semibold text-[#7130C7] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7130C7]"><ArrowLeft className="h-4 w-4" aria-hidden /> {v("back")}</button>
        <header>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#7130C7]">{v("eyebrow")}</p>
          <h1 className="mt-1 font-body font-bold text-3xl sm:text-4xl">{name ? v("titleNamed", { name }) : v("title")}</h1>
          {o ? <div aria-live="polite"><p className="mt-2 text-lg font-semibold">{o.total.sessions === 0 ? v("headlineNone", { weeks }) : v("headline", { n: o.total.activeDays, days: o.days })}</p>{sub ? <p className="text-sm text-[#6b5a75]">{sub}</p> : null}</div> : null}
          <div role="group" aria-label={v("period")} className="sticky top-2 z-10 mt-3 inline-flex rounded-full bg-white p-1 shadow-md">
            {([14, 28, 84] as const).map((d) => <button key={d} type="button" aria-pressed={days === d} onClick={() => { setDays(d); setDay(null); }} className={`min-h-[44px] rounded-full px-4 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7130C7] ${days === d ? "bg-[#7130C7] text-white" : "text-[#32183E]"}`}>{v(`p${d}`)}</button>)}
          </div>
        </header>

        {q.isLoading ? <div aria-busy="true" aria-label={v("loadingPractice")} className="space-y-3 motion-safe:animate-pulse">{[0, 1, 2].map((i) => <div key={i} className="h-40 rounded-3xl bg-white/70" />)}</div> : q.isError ? <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{(q.error as Error).message}</p> : o && !o.hasAny ? (
          <Card title={v("emptyTitle")}><p className="text-[#6b5a75]">{v("emptyBody")}</p></Card>
        ) : o ? (
          <>
            {o.synthetic ? <p role="note" className="rounded-2xl border border-fuchsia-300 bg-fuchsia-50 p-3 text-sm font-semibold text-fuchsia-900">{v("demo")}</p> : null}
            <div className="grid grid-cols-3 gap-2">
              <Stat icon={CalendarDays} value={`${o.total.activeDays}`} label={v("statDays")} sub={v("statOf", { n: o.days })} />
              <Stat icon={Mic} value={`${o.total.sessions}`} label={v("statSessions")} sub={v("statFinished", { n: o.total.completed })} />
              <Stat icon={Clock} value={o.total.minutes >= 60 ? `${Math.floor(o.total.minutes / 60)}h ${o.total.minutes % 60}m` : `${o.total.minutes}m`} label={v("statTime")} />
            </div>
            {o.highlights.length ? <ul className="flex flex-wrap gap-2" aria-label={v("hlLabel")}>{o.highlights.map((h) => <li key={h.id} className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-sm font-semibold shadow-sm"><Sparkles className="h-4 w-4 text-[#7130C7]" aria-hidden />{hl(h)}</li>)}</ul> : null}

            <Card title={v("calTitle")} subtitle={v("calSub")}><CalendarHeat days={o.calendar} selected={day} onPick={(d) => setDay(day === d ? null : d)} /></Card>
            {day ? <DayPanel profileId={profileId} date={day} onClose={() => setDay(null)} neighbours={neighbours} onGo={setDay} /> : null}
            <details><summary>{v("weekTitle")}</summary><Card title={v("weekTitle")} subtitle={v("weekSub")}><WeeklyBars weeks={o.weeks} /></Card>
            <ProgressCard o={o} /></details>
            {o.areas.length > 0 && <Card title={v("areasTitle")} subtitle={v("areasSub")}><AreaList o={o} /></Card>}
            <details><summary>{v("joinTitle")}</summary><Card title={v("joinTitle")} subtitle={v("joinSub")}><ul className="space-y-3">{joins(o).map((t, i) => <li key={i} className="flex gap-3 text-sm"><Lightbulb className="mt-0.5 h-5 w-5 shrink-0 text-[#C7822A]" aria-hidden /><span>{t}</span></li>)}</ul></Card>
            <Card title={v("todTitle")} subtitle={v("todSub")}><TimeOfDay t={o.timeOfDay} /></Card></details>
            <p className="px-1 text-xs text-[#6b5a75]">{v("note")}</p>
          </>) : null}
      </div>
    </main>
  );
}
