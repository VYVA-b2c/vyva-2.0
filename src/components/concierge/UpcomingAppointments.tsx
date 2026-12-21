import { useQuery } from "@tanstack/react-query";
import { CalendarDays, ChevronDown, Clock, MapPin } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { useLanguage } from "@/i18n";
import { apiFetch } from "@/lib/queryClient";

type Visit = {
  id: string;
  event_type: string;
  status: string;
  scheduled_for?: string | null;
  title: string;
  description?: string | null;
  metadata?: { location?: string; reference?: string; provider_name?: string } | null;
};

function upcoming(events: Visit[]) {
  const now = Date.now();
  return events.flatMap(event => {
    if (event.event_type !== "appointment" || event.status !== "upcoming" || !event.scheduled_for) return [];
    const date = new Date(event.scheduled_for);
    return date.getTime() >= now ? [{ event, date }] : [];
  }).sort((a, b) => a.date.getTime() - b.date.getTime());
}

export function UpcomingAppointments() {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const navigate = useNavigate();
  const es = language.startsWith("es");
  const events = useQuery<{ events: Visit[] }>({
    queryKey: ["/api/profile/scheduled-events"],
    queryFn: async () => {
      const response = await apiFetch("/api/profile/scheduled-events");
      if (!response.ok) throw new Error("Schedule unavailable");
      return response.json();
    },
    refetchInterval: 60_000,
    retry: false,
  });
  const visits = upcoming(events.data?.events ?? []);
  const visit = ({ event, date }: typeof visits[number]) => (
    <details key={event.id} className="visit-item group">
      <summary className="flex min-h-[72px] cursor-pointer list-none items-center gap-3 py-3">
        <time dateTime={date.toISOString()} className="visit-date">
          <span>{date.toLocaleDateString(language, { month: "short" })}</span>
          <strong>{date.getDate()}</strong>
        </time>
        <span className="min-w-0 flex-1">
          <strong className="block text-[18px] leading-snug">{event.title}</strong>
          <span className="visit-time">
            <Clock size={16} aria-hidden="true" />
            {date.toLocaleDateString(language, { weekday: "long" })} · {date.toLocaleTimeString(language, { hour: "numeric", minute: "2-digit" })}
          </span>
        </span>
        <ChevronDown size={20} className="visit-link shrink-0 group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="grid gap-2 pb-3 text-[15px] leading-snug">
        <p>{date.toLocaleString(language, { dateStyle: "long", timeStyle: "short" })}</p>
        {event.metadata?.location && <p className="flex items-start gap-2"><MapPin className="mt-0.5 shrink-0" size={17} aria-hidden="true" />{event.metadata.location}</p>}
        {event.description && <p className="whitespace-pre-line">{event.description}</p>}
        {event.metadata?.reference && <p>{t("appointments.reference", es ? "Referencia" : "Reference")} · {event.metadata.reference}</p>}
        <button type="button" className="visit-link min-h-11 text-left font-bold" onClick={() => navigate("/settings/scheduled-support")}>
          {t("appointments.schedule", es ? "Ver mi agenda" : "View my schedule")}
        </button>
      </div>
    </details>
  );

  if (events.isLoading) return <p role="status">{t("common.loading", "Loading…")}</p>;
  if (events.isError) return (
    <div role="alert" className="visit-card p-4">
      <p>{t("appointments.loadError", es ? "No se han podido cargar tus citas." : "Couldn’t load your appointments.")}</p>
      <button type="button" className="visit-link min-h-11 font-bold" onClick={() => void events.refetch()}>{t("common.retry", "Try again")}</button>
    </div>
  );
  if (!visits.length) return (
    <p className="visit-muted flex items-center gap-2 py-2 text-[16px] font-semibold">
      <CalendarDays size={21} aria-hidden="true" />
      {t("appointments.empty", es ? "No hay próximas citas guardadas." : "No upcoming appointments saved.")}
    </p>
  );
  return (
    <section className="visit-card px-4 pb-1 pt-4" data-testid="upcoming-appointments">
      <h2 className="visit-link text-[15px] font-bold">{t("appointments.next", es ? "Próxima cita" : "Next appointment")}</h2>
      {visit(visits[0])}
      {visits.length > 1 && (
        <details className="visit-more">
          <summary className="visit-link flex min-h-12 cursor-pointer list-none items-center justify-between font-bold">
            {t("appointments.upcoming", es ? "Más citas" : "More appointments")} ({visits.length - 1})
            <ChevronDown size={18} aria-hidden="true" />
          </summary>
          {visits.slice(1).map(visit)}
        </details>
      )}
    </section>
  );
}
