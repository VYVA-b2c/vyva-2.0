import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BellRing, Brain, CalendarDays, ChevronDown, ChevronRight, History, Pause,
  Phone, Pill, Play, Plus, ShieldCheck, SlidersHorizontal, type LucideIcon,
} from "lucide-react";
import { CanonicalDetailFlowShell, CanonicalVoiceButton } from "@/components/CanonicalDetailFlowShell";
import { apiFetch } from "@/lib/queryClient";
import { useLanguage } from "@/i18n";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/AuthContext";
import "./reminders.css";

function ActivitySetup({language}: {language: string}) {
  const {user} = useAuth();
  const navigate = useNavigate();
  if (!user?.activeProfileId || user.needsProfileSelection || user.activeProfileRole !== "elder") return null;
  const titles: Record<string, string> = {
    en: "Set up activities with my profile", fr: "Configurer mes activités avec mon profil",
    de: "Aktivitäten mit meinem Profil einrichten", es: "Configurar actividades con mi perfil",
    pt: "Configurar atividades com o meu perfil",
  };
  return <MenuRow label={titles[language.slice(0,2)] ?? titles.en} icon={CalendarDays} onClick={() => navigate("/settings/activities")} />;
}

type Schedule = {
  id: string;
  interaction_type: "CHECK_IN" | "BRAIN_COACH" | "MEDICATION" | "SYMPTOM_FOLLOWUP" | "CONCIERGE_FOLLOWUP";
  friendly_label?: string | null;
  user_description?: string | null;
  status: "ACTIVE" | "PAUSED" | "CANCELLED";
  frequency_type: "DAILY" | "WEEKLY" | "CUSTOM" | "ONE_OFF";
  frequency_value?: Record<string, unknown> | null;
  days_of_week: string[];
  times_of_day: string[];
  timezone: string;
  preferred_language: string;
  quiet_hours_start: string;
  quiet_hours_end: string;
  escalation_contacts?: Array<{ name?: string; contact?: string; relationship?: string }>;
  next_run_at?: string | null;
  last_completed_at?: string | null;
  last_result?: string | null;
  is_paused: boolean;
  pause_until?: string | null;
  pause_reason?: string | null;
  admin_edit_allowed: boolean;
  consent_status?: string | null;
  source_ref_id?: string | null;
};

type InteractionLog = {
  id: string;
  scheduled_interaction_id?: string | null;
  interaction_type: string;
  scheduled_for?: string | null;
  completed_at?: string | null;
  outcome: "COMPLETED" | "MISSED" | "NO_RESPONSE" | "CANCELLED" | "ESCALATED";
  summary?: string | null;
  created_at: string;
};

type ScheduledEvent = {
  id: string;
  event_type: string;
  title: string;
  description?: string | null;
  channel: string;
  scheduled_for?: string | null;
  display_time?: string | null;
  timezone: string;
  recurrence: string;
  status: string;
  source: string;
  created_by?: string | null;
  updated_by?: string | null;
  created_at?: string;
  updated_at?: string;
  read_only?: boolean;
  metadata?: { location?: string };
};

const dayOptions = [
  { value: "MON", label: "Mon" },
  { value: "TUE", label: "Tue" },
  { value: "WED", label: "Wed" },
  { value: "THU", label: "Thu" },
  { value: "FRI", label: "Fri" },
  { value: "SAT", label: "Sat" },
  { value: "SUN", label: "Sun" },
];

const languageOptions = [
  { value: "es", label: "Español" },
  { value: "en", label: "English" },
  { value: "fr", label: "Français" },
  { value: "de", label: "Deutsch" },
  { value: "it", label: "Italiano" },
  { value: "pt", label: "Português" },
];

// Existing schedules can carry default Spanish copy even on English profiles.
// Only localize the built-in text. Preserve names and notes entered by the user.
const defaults: Record<string, string> = {
  "Llamadas de seguimiento": "Check-in call",
  "Entrenador de memoria": "Brain Coach",
  "Recordatorios de medicacion": "Medication reminder",
  "Seguimiento de sintomas": "Symptom follow-up",
  "Seguimiento de concierge": "Concierge follow-up",
  "Una llamada amable para saber como estas y si necesitas ayuda.": "A quick call to see how you’re doing.",
  "Sesiones suaves para memoria, atencion y compania.": "Time for a short memory game.",
  "Recordatorios sencillos para ayudarte con tus tomas.": "A reminder for your medication.",
  "Un seguimiento breve despues de contar como te encuentras.": "A follow-up on how you’re feeling.",
  "Ayuda programada para tareas y recados.": "A follow-up on your tasks.",
};

function englishSchedule(s: Schedule) {
  const name = s.friendly_label;
  const med = s.frequency_value?.medication_name;
  return {
    ...s,
    friendly_label: name && Object.hasOwn(defaults, name) ? defaults[name]
      : typeof med === "string" && name === `Recordatorio: ${med}` ? `Reminder for ${med}` : name,
    user_description: s.user_description && Object.hasOwn(defaults, s.user_description) ? defaults[s.user_description] : s.user_description,
  };
}

const labels: Record<string, string> = {
  CHECK_IN: "Check-in call", BRAIN_COACH: "Brain Coach", MEDICATION: "Medication reminder",
  SYMPTOM_FOLLOWUP: "Symptom follow-up", CONCIERGE_FOLLOWUP: "Concierge follow-up",
};
const outcomes = {
  COMPLETED: "Completed", MISSED: "Missed", NO_RESPONSE: "No response", CANCELLED: "Cancelled", ESCALATED: "Help requested",
};
const eventTypes: Record<string, string> = {
  check_in_call: "Check-in call", medication_reminder: "Reminder", brain_coach: "Brain Coach",
  vyva_chat: "VYVA chat", social_room_session: "Social room", concierge_call: "Concierge", appointment: "Appointment",
};
const active = (s: Schedule) => s.status === "ACTIVE" && !s.is_paused;
const titleOf = (s: Schedule) => s.friendly_label?.trim() || labels[s.interaction_type];
const selectedDays = (s: Schedule) => s.frequency_type === "WEEKLY" || s.frequency_type === "CUSTOM"
  || (s.frequency_type === "DAILY" && s.days_of_week.length > 0 && s.days_of_week.length < 7);

function frequency(s: Schedule) {
  if (s.frequency_type === "ONE_OFF") return "Once";
  if (!selectedDays(s)) return "Every day";
  return dayOptions.filter(day => s.days_of_week.includes(day.value)).map(day => day.label).join(", ") || "Selected days";
}

function timestamp(value?: string | null) {
  return value ? Date.parse(value) : NaN;
}

function clockTime(time: string) {
  const match = /^(\d{1,2}):(\d{2})/.exec(time);
  if (!match) return time;
  return new Date(2000, 0, 1, Number(match[1]), Number(match[2]))
    .toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

function dateLabel(value?: string | null, relative = false) {
  if (!Number.isFinite(timestamp(value))) return "Time not set";
  const day = new Date(value!);
  const today = new Date();
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);
  const time = day.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (relative && day.toDateString() === today.toDateString()) return "Today · " + time;
  if (relative && day.toDateString() === tomorrow.toDateString()) return "Tomorrow · " + time;
  const date = day.toLocaleDateString(undefined, {
    weekday: "short", day: "numeric", month: "short", year: day.getFullYear() === today.getFullYear() ? undefined : "numeric",
  });
  return date + " · " + time;
}

function ReminderIcon({ schedule }: { schedule: Schedule }) {
  const type = schedule.interaction_type;
  const Icon = type === "MEDICATION" ? Pill : type === "BRAIN_COACH" ? Brain : type === "CHECK_IN" ? Phone : BellRing;
  return <span className="rem-icon" data-type={type}><Icon size={22} aria-hidden /></span>;
}

function DetailsRow({ label, value }: { label: string; value: string }) {
  return <div className="rem-pair"><dt>{label}</dt><dd>{value}</dd></div>;
}

function MenuRow({ icon: Icon, label, detail, onClick }: { icon: LucideIcon; label: string; detail?: string; onClick: () => void }) {
  return (
    <button type="button" className="rem-row" onClick={onClick}>
      <Icon aria-hidden size={21} />
      <strong>{label}</strong>
      {detail && <span className="rem-muted">{detail}</span>}
      <ChevronRight size={18} aria-hidden />
    </button>
  );
}

function QueryState({ query, name, empty }: {
  query: { isLoading: boolean; isError: boolean; refetch: () => unknown };
  name: string; empty: string;
}) {
  if (query.isError) return (
    <div role="alert" className="rem-card rem-block">
      Couldn’t load {name}.
      <button className="rem-link" onClick={() => query.refetch()}>Try again</button>
    </div>
  );
  return <p className="rem-card rem-block rem-muted" role="status">{query.isLoading ? "Loading…" : empty}</p>;
}

function repeats(event: ScheduledEvent) {
  return event.status === "recurring" || ["daily", "weekly", "monthly"].includes(event.recurrence);
}

function EventRow({ event, now }: { event: ScheduledEvent; now: number }) {
  // The events API stores the start of a series, not the next occurrence.
  const started = repeats(event) && timestamp(event.scheduled_for) < now;
  const interval = event.recurrence && event.recurrence !== "none" ? event.recurrence : null;
  const owner = event.created_by === "admin" || event.updated_by === "admin" || event.source === "admin"
    ? "VYVA team" : event.source === "system" ? "VYVA" : "You";
  return (
    <details className="rem-event">
      <summary className="rem-row">
        <span className="rem-icon"><CalendarDays size={21} aria-hidden /></span>
        <span className="rem-grow">
          <strong>{event.title}</strong>
          <small>{started
            ? interval ? `Repeats ${interval}` : "Repeating event"
            : event.display_time || dateLabel(event.scheduled_for, true)}</small>
        </span>
        <ChevronDown size={20} aria-hidden />
      </summary>
      <div className="rem-event-body">
        {event.metadata?.location && <strong>{event.metadata.location}</strong>}
        {event.description && <p>{event.description}</p>}
        <dl>
          <DetailsRow label={eventTypes[event.event_type] || "Event"} value={event.status.charAt(0).toUpperCase() + event.status.slice(1)} />
          <DetailsRow label="Via" value={event.channel === "app" ? "VYVA app" : event.channel} />
          {started
            ? <DetailsRow label="First event" value={dateLabel(event.scheduled_for)} />
            : <DetailsRow label="Repeats" value={interval || (repeats(event) ? "Yes" : "Never")} />}
          <DetailsRow label="Scheduled by" value={owner} />
        </dl>
      </div>
    </details>
  );
}

async function readError(response: Response) {
  const body = await response.clone().json().catch(() => null);
  return body?.error ?? "We could not save that change. Please try again.";
}

type ReminderChanges = Pick<Schedule, "frequency_type" | "days_of_week" | "times_of_day" | "preferred_language" | "pause_until" | "quiet_hours_start" | "quiet_hours_end" | "escalation_contacts">;

function ReminderEditor({ schedule, options, saving, onOptions, onCancel, onSave }: {
  schedule: Schedule;
  options: boolean;
  saving: boolean;
  onOptions: (show: boolean) => void;
  onCancel: () => void;
  onSave: (changes: ReminderChanges) => void;
}) {
  const [draft, setDraft] = useState<ReminderChanges>(() => ({
    frequency_type: selectedDays(schedule) && schedule.frequency_type === "DAILY" ? "WEEKLY" : schedule.frequency_type,
    days_of_week: schedule.days_of_week,
    times_of_day: schedule.times_of_day.length ? schedule.times_of_day : ["10:00"],
    preferred_language: schedule.preferred_language,
    pause_until: schedule.pause_until,
    quiet_hours_start: schedule.quiet_hours_start,
    quiet_hours_end: schedule.quiet_hours_end,
    escalation_contacts: schedule.escalation_contacts,
  }));
  const [error, setError] = useState("");
  const patch = (change: Partial<ReminderChanges>) => {
    setError("");
    setDraft(current => ({ ...current, ...change }));
  };
  const contact = draft.escalation_contacts?.[0];
  const setContact = (change: { name?: string; contact?: string }) => {
    patch({ escalation_contacts: [{ ...contact, ...change }, ...(draft.escalation_contacts?.slice(1) ?? [])] });
  };
  const days = draft.frequency_type === "WEEKLY" || draft.frequency_type === "CUSTOM";
  const times = draft.times_of_day;
  const submit = () => {
    if (options) { onOptions(false); return; }
    if (days && !draft.days_of_week.length) { setError("Choose at least one day."); return; }
    if (times.some(time => !time)) { setError("Choose a time for each reminder."); return; }
    if (new Set(times).size !== times.length) { setError("Choose a different time for each reminder."); return; }
    onSave({ ...draft, days_of_week: days ? draft.days_of_week : [] });
  };

  return (
    <form className="rem-stack rem-form" onSubmit={e => { e.preventDefault(); submit(); }}>
      <div className="rem-card rem-block rem-stack">
        <h2 className="rem-line"><ReminderIcon schedule={schedule} />{titleOf(schedule)}</h2>
        {options ? (
          <>
            <label>Language
              <select value={draft.preferred_language} onChange={e => patch({ preferred_language: e.target.value })}>
                {languageOptions.map(lang => <option key={lang.value} value={lang.value}>{lang.label}</option>)}
              </select>
            </label>
            <fieldset>
              <legend>Quiet hours</legend>
              <div className="rem-two">
                <label>From<input type="time" value={draft.quiet_hours_start ?? ""} onChange={e => patch({ quiet_hours_start: e.target.value })} /></label>
                <label>To<input type="time" value={draft.quiet_hours_end ?? ""} onChange={e => patch({ quiet_hours_end: e.target.value })} /></label>
              </div>
            </fieldset>
            <label>Pause until (optional)
              <input type="date" value={draft.pause_until?.slice(0, 10) ?? ""}
                onChange={e => patch({ pause_until: e.target.value ? `${e.target.value}T00:00:00.000Z` : null })} />
            </label>
            <details className="rem-event">
              <summary className="rem-row"><strong>Contact for help</strong><ChevronDown size={18} aria-hidden /></summary>
              <div className="rem-stack">
                <label>Name<input value={contact?.name ?? ""} maxLength={120} onChange={e => setContact({ name: e.target.value })} /></label>
                <label>Phone or email<input value={contact?.contact ?? ""} maxLength={120} onChange={e => setContact({ contact: e.target.value })} /></label>
              </div>
            </details>
          </>
        ) : (
          <>
            <label>Repeat
              <select value={draft.frequency_type} onChange={e => patch({ frequency_type: e.target.value as Schedule["frequency_type"] })}>
                <option value="DAILY">Every day</option>
                <option value="WEEKLY">Selected days</option>
                {draft.frequency_type === "CUSTOM" && <option value="CUSTOM">Custom days</option>}
                <option value="ONE_OFF">Once</option>
              </select>
            </label>
            {days && (
              <fieldset>
                <legend className="sr-only">Which days?</legend>
                <div className="rem-days">
                  {dayOptions.map(day => {
                    const chosen = draft.days_of_week.includes(day.value);
                    return (
                      <button key={day.value} type="button" aria-pressed={chosen}
                        onClick={() => patch({ days_of_week: chosen ? draft.days_of_week.filter(value => value !== day.value) : [...draft.days_of_week, day.value] })}>
                        {day.label}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            )}
            <fieldset>
              <legend>Time <span className="rem-muted">· {schedule.timezone.replace(/_/g, " ")}</span></legend>
              {times.map((time, index) => (
                <div className="rem-line" key={index}>
                  <input aria-label={`Time ${index + 1}`} type="time" value={time}
                    onChange={e => patch({ times_of_day: times.map((value, i) => i === index ? e.target.value : value) })} />
                  {times.length > 1 && <button className="rem-link" type="button" aria-label={`Remove time ${index + 1}`}
                    onClick={() => patch({ times_of_day: times.filter((_, i) => i !== index) })}>Remove</button>}
                </div>
              ))}
              <button type="button" className="rem-link" onClick={() => patch({ times_of_day: [...times, ""] })}>
                <Plus size={18} aria-hidden />Add another time
              </button>
            </fieldset>
            <div className="rem-divider">
              <MenuRow label="More options" icon={SlidersHorizontal} onClick={() => onOptions(true)} />
            </div>
          </>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="rem-actions">
        {!options && <button type="button" className="rem-secondary" disabled={saving} onClick={onCancel}>Cancel</button>}
        <button className="rem-primary" disabled={saving} type="submit">{options ? "Done" : saving ? "Saving…" : "Save reminder"}</button>
      </div>
    </form>
  );
}

type View = "home" | "detail" | "edit" | "options" | "events" | "history" | "access" | "changes";
const titles: Record<View, string> = {
  home: "My Reminders", detail: "Reminder details", edit: "Edit reminder", options: "More options",
  events: "Upcoming events", history: "Activity history", access: "Caregiver help", changes: "Recent changes",
};

function ReminderList({ schedules, onPick }: { schedules: Schedule[]; onPick: (id: string) => void }) {
  const first = schedules[0];
  const next = first && active(first) && timestamp(first.next_run_at) >= Date.now() ? first : null;
  const others = next ? schedules.slice(1) : schedules;
  return (
    <>
      {next && (
        <button className="rem-card rem-next" onClick={() => onPick(next.id)}>
          <span className="rem-kicker"><BellRing size={17} aria-hidden />Next reminder</span>
          <strong>{dateLabel(next.next_run_at, true)}</strong>
          <span className="rem-line"><ReminderIcon schedule={next} /><b>{titleOf(next)}</b><ChevronRight aria-hidden size={19} /></span>
        </button>
      )}
      {others.length > 0 && (
        <section>
          <h2>{next ? "Other reminders" : "Your reminders"}</h2>
          <div className="rem-card rem-list">
            {others.map(s => (
              <button key={s.id} className="rem-row" onClick={() => onPick(s.id)}>
                <ReminderIcon schedule={s} />
                <span className="rem-grow">
                  <strong>{titleOf(s)}</strong>
                  <small>{frequency(s)}{active(s) && s.times_of_day.length > 0 && " · " + s.times_of_day.map(clockTime).join(", ")}</small>
                </span>
                {!active(s) && <span className="rem-tag">Paused</span>}
                <ChevronRight size={18} aria-hidden />
              </button>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

function ReminderDetail({ schedule: s, logs, pending, edit, toggle }: {
  schedule: Schedule; logs: InteractionLog[]; pending: boolean; edit: () => void; toggle: () => void;
}) {
  const enabled = active(s);
  const last = logs.find(log => log.scheduled_interaction_id === s.id);
  const med = s.frequency_value?.medication_name;
  const title = titleOf(s);
  const pauseDate = s.pause_until && timestamp(s.pause_until) > Date.now() ? s.pause_until.slice(0, 10) : null;
  return (
    <>
      <section className="rem-card rem-block">
        <h2 className="rem-line"><ReminderIcon schedule={s} />{title}</h2>
        {s.user_description && s.user_description !== title && <p className="rem-muted">{s.user_description}</p>}
        <div className="rem-highlight">
          {enabled ? (
            <><b>Next reminder</b><strong>{timestamp(s.next_run_at) >= Date.now() ? dateLabel(s.next_run_at, true) : "Time not set"}</strong></>
          ) : <strong>{pauseDate ? `Paused until ${pauseDate}` : "Paused"}</strong>}
        </div>
        <dl>
          <DetailsRow label="Repeat" value={frequency(s)} />
          <DetailsRow label={s.times_of_day.length > 1 ? "Times" : "Time"} value={s.times_of_day.map(clockTime).join(", ") || "Not set"} />
          {s.interaction_type === "MEDICATION" && typeof med === "string" && !title.includes(med) && !s.user_description?.includes(med)
            && <DetailsRow label="Medication" value={med} />}
          {s.interaction_type === "BRAIN_COACH" && <DetailsRow label="Session" value={String(s.frequency_value?.session_type ?? "Memory")} />}
          <DetailsRow label="Last result" value={last ? outcomes[last.outcome] : s.last_result || "No activity yet"} />
        </dl>
      </section>
      <button className="rem-primary" disabled={pending} onClick={edit}>Edit reminder</button>
      <button className="rem-secondary" disabled={pending} onClick={toggle}>
        {enabled ? <><Pause size={18} aria-hidden />Pause reminder</> : <><Play size={18} aria-hidden />Resume reminder</>}
      </button>
    </>
  );
}

function nextTime(s: Schedule, now: number) {
  const time = timestamp(s.next_run_at);
  if (!active(s)) return Infinity;
  return time >= now ? time : Number.MAX_SAFE_INTEGER;
}

export default function ScheduledSupportSettings() {
  const navigate = useNavigate();
  const { language } = useLanguage();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const location = useLocation();
  const [view, setView] = useState<View>("home");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(interval);
  }, []);

  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const heading = container.current?.closest(".rem-frame")?.querySelector<HTMLElement>("h1");
    if (heading) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
      heading.closest(".rem-frame")?.scrollIntoView?.({ block: "start" });
    }
  }, [view]);

  const schedulesQuery = useQuery<{ schedules: Schedule[] }>({
    queryKey: ["/api/users/me/schedules"],
    refetchInterval: 60_000,
  });
  const eventsQuery = useQuery<{ events: ScheduledEvent[] }>({
    queryKey: ["/api/profile/scheduled-events"],
  });
  const logsQuery = useQuery<{ logs: InteractionLog[] }>({
    queryKey: ["/api/users/me/interaction-logs"],
  });
  const auditQuery = useQuery<{ logs: Array<{ id: string; changed_by_role: string; created_at: string; new_value?: unknown }> }>({
    queryKey: ["/api/users/me/consent-audit-logs"],
  });

  const schedules = (schedulesQuery.data?.schedules ?? [])
    .filter(s => s.status !== "CANCELLED")
    .map(schedule => language.startsWith("en") ? englishSchedule(schedule) : schedule)
    .sort((a, b) => nextTime(a, now) - nextTime(b, now));
  const eventTime = (event: ScheduledEvent) => {
    const time = timestamp(event.scheduled_for);
    return time >= now ? time : Infinity;
  };
  const scheduledEvents = (eventsQuery.data?.events ?? [])
    .filter(event => !event.read_only && !event.id.startsWith("medication:")
      && !["cancelled", "completed"].includes(event.status)
      && (!event.scheduled_for || timestamp(event.scheduled_for) >= now || repeats(event)))
    .sort((a, b) => eventTime(a) - eventTime(b));
  const logs = logsQuery.data?.logs ?? [];

  const saveMutation = useMutation({
    mutationFn: async ({ id, changes }: { id: string; changes: ReminderChanges }) => {
      const response = await apiFetch(`/api/schedules/${id}`, {
        method: "PATCH",
        body: JSON.stringify(changes),
      });
      if (!response.ok) throw new Error(await readError(response));
      return response.json();
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["/api/users/me/schedules"] });
      setView("detail");
      queryClient.invalidateQueries({ queryKey: ["/api/users/me/consent-audit-logs"] });
      toast({ title: "Reminder saved" });
    },
    onError: (error) => {
      toast({ title: "Could not save", description: error instanceof Error ? error.message : undefined, variant: "destructive" });
    },
  });

  const statusMutation = useMutation({
    mutationFn: async ({ id, action }: { id: string; action: "pause" | "resume" }) => {
      const response = await apiFetch(`/api/schedules/${id}/${action}`, { method: "POST", body: JSON.stringify({}) });
      if (!response.ok) throw new Error(await readError(response));
      return response.json();
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["/api/users/me/schedules"] }),
        queryClient.invalidateQueries({ queryKey: ["/api/users/me/consent-audit-logs"] }),
      ]);
    },
    onError: (error) => {
      toast({ title: "Could not change the status", description: error instanceof Error ? error.message : undefined, variant: "destructive" });
    },
  });

  const consentMutation = useMutation({
    mutationFn: async (allowed: boolean) => {
      const results = await Promise.allSettled(schedules.map(async (schedule) => {
        const response = await apiFetch(`/api/schedules/${schedule.id}`, {
          method: "PATCH",
          body: JSON.stringify({ admin_edit_allowed: allowed }),
        });
        if (!response.ok) throw new Error(await readError(response));
      }));
      const failed = results.find(result => result.status === "rejected");
      if (failed?.status === "rejected") throw failed.reason;
    },
    onSuccess: async (_data, allowed) => {
      await queryClient.invalidateQueries({ queryKey: ["/api/users/me/schedules"] });
      queryClient.invalidateQueries({ queryKey: ["/api/users/me/consent-audit-logs"] });
      toast({
        title: allowed ? "Care team help allowed" : "Care team help turned off",
        description: allowed
          ? "Your caregiver or the VYVA team can help you manage schedules."
          : "Only you can change your schedules.",
      });
    },
    onError: (error) => {
      queryClient.invalidateQueries({ queryKey: ["/api/users/me/schedules"] });
      queryClient.invalidateQueries({ queryKey: ["/api/users/me/consent-audit-logs"] });
      toast({ title: "Could not save permission", description: error instanceof Error ? error.message : undefined, variant: "destructive" });
    },
  });

  const selected = schedules.find(schedule => schedule.id === selectedId);
  const page = !selected && ["detail", "edit", "options"].includes(view) ? "home" : view;
  const allowed = schedules.filter(schedule => schedule.admin_edit_allowed).length;
  const permission = !allowed ? "Off" : allowed === schedules.length ? "On" : "Some";
  const busy = saveMutation.isPending || statusMutation.isPending || consentMutation.isPending;
  function back() {
    if (busy) return;
    if (page === "home") {
      navigate(location.state?.from === "/meds" ? "/meds" : "/settings");
      return;
    }
    setView(page === "options" ? "edit" : page === "edit" ? "detail" : "home");
  }

  return (
    <CanonicalDetailFlowShell
      shellContract={{
        shellId: "home.production", headerId: "detail.voice-touch", headerTitle: titles[page],
        containerId: "flow.rounded-card", bottomNavId: "home-sos-reports", composer: "hidden",
      }}
      onBack={back}
      headerAction={<CanonicalVoiceButton label="Talk to VYVA" contextHint="Help me understand my reminders and schedule." agentSlug="settings" />}
      frameClassName="rem-frame"
      backTestId="rem-back"
    >
      <div ref={container} className="rem-page rem-stack" data-testid="my-reminders" data-view={page}>
        {page === "home" && (
          <>
            {schedules.length ? (
              <ReminderList schedules={schedules} onPick={id => { setSelectedId(id); setView("detail"); }} />
            ) : schedulesQuery.isLoading || schedulesQuery.isError ? (
              <QueryState query={schedulesQuery} name="reminders" empty="" />
            ) : (
              <section className="rem-card rem-empty">
                <span className="rem-icon"><BellRing aria-hidden /></span>
                <h2>No reminders yet</h2>
                <p className="rem-muted">Your check-ins, medication reminders and Brain Coach sessions will appear here.</p>
              </section>
            )}
            <section className="rem-card rem-list" aria-label="Schedule and settings">
              {import.meta.env.VITE_ACCOUNT_ACTIVITIES === "true" && <ActivitySetup language={language} />}
              <MenuRow label="Upcoming events" icon={CalendarDays} detail={scheduledEvents.length ? String(scheduledEvents.length) : undefined} onClick={() => setView("events")} />
              <MenuRow label="Activity history" icon={History} onClick={() => setView("history")} />
              <MenuRow label="Caregiver help" icon={ShieldCheck} detail={schedules.length ? permission : undefined} onClick={() => setView("access")} />
            </section>
          </>
        )}

        {selected && page === "detail" && (
          <ReminderDetail schedule={selected} logs={logs} pending={busy} edit={() => setView("edit")}
            toggle={() => statusMutation.mutate({ id: selected.id, action: active(selected) ? "pause" : "resume" })} />
        )}

        {selected && (page === "edit" || page === "options") && (
          <ReminderEditor key={selected.id} schedule={selected} saving={busy} options={page === "options"}
            onOptions={show => setView(show ? "options" : "edit")} onCancel={back}
            onSave={changes => saveMutation.mutate({ id: selected.id, changes })} />
        )}

        {page === "events" && (
          scheduledEvents.length ? (
            <div className="rem-card rem-list">
              {scheduledEvents.map(event => <EventRow event={event} key={event.id} now={now} />)}
            </div>
          ) : <QueryState query={eventsQuery} name="events" empty="No upcoming events." />
        )}

        {(page === "history" || page === "changes") && (
          <>
            <div className="rem-tabs" role="group" aria-label="History">
              <button aria-pressed={page === "history"} onClick={() => setView("history")}>Activity</button>
              <button aria-pressed={page === "changes"} onClick={() => setView("changes")}>Changes</button>
            </div>
            {page === "history" ? (
              logs.length ? (
                <div className="rem-card rem-list">
                  {logs.slice(0, 5).map(log => (
                    <div className="rem-log" key={log.id}>
                      <strong>{schedules.find(s => s.id === log.scheduled_interaction_id)?.friendly_label || labels[log.interaction_type] || "Reminder"}</strong>
                      <small>{dateLabel(log.completed_at ?? log.scheduled_for ?? log.created_at)}</small>
                      <span className="rem-result" data-complete={log.outcome === "COMPLETED"}>{outcomes[log.outcome] || log.outcome}</span>
                      {log.summary && <p>{log.summary}</p>}
                    </div>
                  ))}
                </div>
              ) : <QueryState query={logsQuery} name="activity" empty="No reminder activity yet." />
            ) : auditQuery.data?.logs?.length ? (
              <div className="rem-card rem-list">
                {auditQuery.data.logs.slice(0, 4).map(log => (
                  <div key={log.id} className="rem-log">
                    <strong>{log.changed_by_role === "elder" ? "Changed by you" : "Changed by your care team"}</strong>
                    <small>{dateLabel(log.created_at)}</small>
                  </div>
                ))}
              </div>
            ) : <QueryState query={auditQuery} name="changes" empty="No recent schedule or permission changes." />}
          </>
        )}

        {page === "access" && (
          <>
            <section className="rem-card rem-block">
              <h2 className="rem-line"><span className="rem-icon" data-type="CHECK_IN"><ShieldCheck aria-hidden /></span>Who can edit?</h2>
              <p className="rem-muted">You can let your caregiver or the VYVA team change your reminder schedules.</p>
              {schedules.length ? (
                <>
                  <div className="rem-highlight">
                    <b>Care team access</b>
                    <strong>{permission === "Some" ? `${allowed} of ${schedules.length} reminders` : allowed ? "All reminders" : "Off"}</strong>
                  </div>
                  <button className="rem-primary" disabled={busy} onClick={() => consentMutation.mutate(!allowed)}>
                    {allowed ? "Turn off access for all" : "Allow access to all reminders"}
                  </button>
                </>
              ) : <QueryState query={schedulesQuery} name="reminders" empty="You can allow access once you have a reminder." />}
            </section>
            <div className="rem-card rem-list">
              <MenuRow icon={History} label="Recent changes" onClick={() => setView("changes")} />
            </div>
          </>
        )}
      </div>
    </CanonicalDetailFlowShell>
  );
}
