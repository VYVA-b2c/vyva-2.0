import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckinReading, checkinDate } from "@/components/CheckinReading";
import { useHomeMasterTheme } from "@/hooks/useHomeMasterTheme";
import { useLocation, useNavigate } from "react-router-dom";
import { Activity, ArrowLeft, CalendarDays, Car, AlertTriangle, ChevronRight, ClipboardList, Compass, HeartPulse, Loader2, Mail, PhoneCall, Share2, ShoppingBasket, Stethoscope, Users } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useProfile } from "@/contexts/ProfileContext";
import { sanitizePhoneHref } from "@/lib/emergencyContacts";
import { checkinActionNavigationFor, type CheckinActionNavigation } from "./CheckHowIFeelScreen";
import { useLanguage } from "@/i18n";

type CheckinHistoryReport = {
  id: string;
  completed_at: string;
  energy_level: number | null;
  mood: string | null;
  sleep_quality: string | null;
  symptoms: string[];
  social_contact: string | null;
  feeling_label: string | null;
  overall_state: "excellent" | "good" | "moderate" | "tired" | "low" | null;
  vyva_reading: string | null;
  right_now: string[];
  today_actions: string[];
  highlight: string | null;
  flag_caregiver: boolean;
  watch_for: string | null;
  language: string | null;
};

type CheckinHistoryResponse = {
  reports: CheckinHistoryReport[];
};

type SavedCheckinServiceAction = {
  key: "call_gp" | "email_gp" | "care" | "appointment" | "ride" | "order" | "quote" | "symptom" | "vitals" | "concierge";
  title: string;
  to: string;
  href?: string;
};

function shareText(report: CheckinHistoryReport, name: string, language = report.language || "es") {
  const spanish = language.startsWith("es");
  const title = spanish ? "Lectura VYVA" : "VYVA check-in";
  return [
    name ? title + (spanish ? " para " : " for ") + name : title,
    checkinDate(report.completed_at, language),
    report.feeling_label,
    report.vyva_reading,
    report.highlight,
    report.today_actions?.length ? (spanish ? "Para hoy" : "For today") : "",
    ...(report.today_actions ?? []).slice(0, 3).map((item) => "- " + item),
    report.watch_for ? (spanish ? "Ten en cuenta: " : "Watch for: ") + report.watch_for : "",
  ].filter(Boolean).join("\n");
}

function normalizeActionText(text: string) {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function savedCheckinServiceActionsFor(report: CheckinHistoryReport): SavedCheckinServiceAction[] {
  const text = normalizeActionText([
    report.highlight ?? "",
    report.watch_for ?? "",
    ...(report.today_actions ?? []),
    ...(report.right_now ?? []),
  ].join(" "));
  const actions: SavedCheckinServiceAction[] = [];
  const add = (action: SavedCheckinServiceAction) => {
    if (!actions.some((item) => item.key === action.key)) actions.push(action);
  };

  const needsCare = /\b(medica|medico|doctor|urgente|emergencia|pecho|falta de aire|confusion|seek medical|medical attention|doctor|urgent)\b/.test(text);
  if (needsCare) {
    add({ key: "care", title: "Hablar con doctor", to: "/health/doctor" });
    add({ key: "appointment", title: "Pedir cita", to: "/concierge" });
    add({ key: "ride", title: "Buscar transporte", to: "/concierge" });
  }
  if (/\b(sintoma|symptom|empeora|worsen|dolor|mareo|fiebre|nausea|preocupa|worries)\b/.test(text)) {
    add({ key: "symptom", title: "Revisar síntomas", to: "/health/symptom-check" });
  }
  if (/\b(signos|vital|pulso|respiracion|presion|oxygen|heart rate|vitals)\b/.test(text)) {
    add({ key: "vitals", title: "Tomar signos", to: "/health/vitals" });
  }
  if (/\b(hidrata|agua|liquidos|electrolitos|farmacia|entrega|compra|pedido|domicilio|hydrat|water|fluids|electrolyte|pharmacy|delivery|groceries|order)\b/.test(text)) {
    add({ key: "order", title: "Pedir entrega", to: "/concierge/shopping" });
  }
  if (/\b(acompan|no estar solo|no estes solo|ayuda en casa|apoyo en casa|cuidador|cuidadora|presupuesto|someone stay|stay with you|not be alone|home care|home help|support at home|companion|quote)\b/.test(text)) {
    add({ key: "quote", title: "Pedir ayuda en casa", to: "/concierge" });
  }
  if (!needsCare && /\b(concierge|para ti hoy|salida|cerca|adaptad|transporte|cita|compania|company|appointment|ride|nearby)\b/.test(text)) {
    add({ key: "concierge", title: "Preparar ayuda", to: "/concierge" });
  }

  return actions;
}

const englishTitles: Partial<Record<SavedCheckinServiceAction["key"], string>> = {
  care: "Talk to a doctor",
  appointment: "Book an appointment",
  ride: "Find a ride",
  symptom: "Check symptoms",
  vitals: "Check vital signs",
  order: "Request delivery",
  quote: "Ask for home help",
  concierge: "Get help",
};

export function savedCheckinActionsWithGpContact(
  actions: SavedCheckinServiceAction[],
  profile: { gpName?: string | null; gpPhone?: string | null; gpEmail?: string | null } | null | undefined,
  report: CheckinHistoryReport,
  name: string,
): SavedCheckinServiceAction[] {
  const hasCareNeed = actions.some((action) => ["care", "appointment", "ride"].includes(action.key));
  if (!hasCareNeed) return actions;

  const gpPhoneHref = sanitizePhoneHref(profile?.gpPhone);
  const gpEmail = profile?.gpEmail?.trim() ?? "";
  if (!gpPhoneHref && !gpEmail) return actions;

  const isEnglish = (report.language ?? "").toLowerCase().startsWith("en");
  const gpName = profile?.gpName?.trim() || (isEnglish ? "GP" : "médico");
  const context = shareText(report, name);
  const directActions: SavedCheckinServiceAction[] = [];

  if (gpPhoneHref) {
    directActions.push({
      key: "call_gp",
      title: isEnglish ? `Call ${gpName}` : `Llamar a ${gpName}`,
      to: "",
      href: gpPhoneHref,
    });
  }

  if (gpEmail) {
    directActions.push({
      key: "email_gp",
      title: isEnglish ? "Email GP" : "Escribir al médico",
      to: "",
      href: `mailto:${gpEmail}?subject=${encodeURIComponent("VYVA saved check-in")}&body=${encodeURIComponent(context)}`,
    });
  }

  return [...directActions, ...actions];
}

export function savedCheckinNavigationFor(report: CheckinHistoryReport, name: string, action: SavedCheckinServiceAction): CheckinActionNavigation {
  const symptomClue = [
    report.watch_for ?? "",
    report.highlight ?? "",
    ...(report.right_now ?? []),
  ].filter(Boolean).slice(0, 3).join(". ");
  const conciergeMessage = `Ayudame a preparar el siguiente paso practico para este check-in guardado de ${name || "la persona"}: ${report.highlight ?? report.feeling_label ?? "bienestar"}. Acciones sugeridas: ${(report.today_actions ?? []).slice(0, 3).join("; ")}. Pideme confirmar antes de reservar, llamar o solicitar nada.`;
  if (action.key === "appointment" || action.key === "ride") {
    const contextText = shareText(report, name) || symptomClue || conciergeMessage;
    const isRide = action.key === "ride";
    return {
      to: "/concierge",
      state: {
        conciergePrefill: {
          kind: isRide ? "ride" : "appointment",
          message: isRide
            ? `Please help me find safe transport options for care based on this saved VYVA check-in. Ask me to confirm before contacting anyone.\n\n${contextText}`
            : `Please help me schedule a care appointment based on this saved VYVA check-in. Ask me to confirm before booking.\n\n${contextText}`,
          source: "daily_checkin",
        },
      },
    };
  }

  return checkinActionNavigationFor(action, {
    reportText: shareText(report, name),
    symptomClue,
    conciergeMessage,
  });
}

const CheckinHistoryScreen = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const { firstName, profile } = useProfile();
  const { language } = useLanguage();
  const location = useLocation();
  const { isDark } = useHomeMasterTheme();
  const spanish = language.startsWith("es");
  const name = firstName.trim();
  const { data, isLoading, isError, refetch } = useQuery<CheckinHistoryResponse>({
    queryKey: ["/api/checkins/history"],
  });
  const reports = useMemo(() => data?.reports ?? [], [data?.reports]);
  const latest = reports[0];
  const averageEnergy = useMemo(() => {
    const values = reports.map((report) => report.energy_level).filter((value): value is number => typeof value === "number");
    if (!values.length) return null;
    return Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10;
  }, [reports]);


  const selected = reports.find((report) => report.id === location.state?.checkinId);
  const title = selected ? (spanish ? "Detalle" : "Check-in details") : (spanish ? "Mis registros" : "My Check-ins");
  const open = (id: string) => navigate(location.pathname + location.search, { state: { checkinId: id } });
  const handleShare = async (report: CheckinHistoryReport) => {
    const text = shareText(report, name, language);
    try {
      if (navigator.share) {
        await navigator.share({ title: spanish ? "Lectura VYVA" : "VYVA check-in", text });
      } else {
        await navigator.clipboard.writeText(text);
        toast({ description: spanish ? "Lectura copiada." : "Check-in copied." });
      }
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      toast({ description: spanish ? "No se pudo compartir la lectura." : "Couldn’t share this check-in." });
    }
  };

  return (
    <div className="checkin-ui ci-history" key={selected?.id ?? "list"} data-home-master-theme={isDark ? "dark" : "light"}>
      <div className="ci-frame">
        <header className="grid grid-cols-[44px_1fr_44px] items-center gap-1">
          <button type="button" className="ci-card ci-back" aria-label={spanish ? "Atrás" : "Back"}
            onClick={() => selected ? navigate(-1) : navigate("/health")}>
            <ArrowLeft size={20} />
          </button>
          <h1 className="ci-title text-center">{title}</h1>
        </header>
        {isLoading ? (
          <p role="status" className="ci-link"><Loader2 className="animate-spin" />{spanish ? "Cargando…" : "Loading…"}</p>
        ) : isError ? (
          <section className="ci-card ci-panel text-center">
            <h2 className="ci-label">{spanish ? "No se pudo cargar el historial" : "Couldn’t load your check-ins"}</h2>
            <button type="button" className="ci-primary" onClick={() => void refetch()}>{spanish ? "Reintentar" : "Try again"}</button>
          </section>
        ) : selected ? (
          <ReportCard report={selected} language={language} name={name} gpProfile={profile} onShare={() => handleShare(selected)} />
        ) : (
          <>
            {latest ? (
              <button type="button" className="ci-card ci-panel text-left" onClick={() => open(latest.id)}>
                <span className="flex items-center gap-3">
                  <span className="ci-icon"><HeartPulse size={22} /></span>
                  <span>
                    <span className="ci-accent block font-bold">{spanish ? "Último registro" : "Latest check-in"}</span>
                    <span className="ci-meta">{checkinDate(latest.completed_at, language)}</span>
                  </span>
                  <ChevronRight className="ci-chevron" size={20} />
                </span>
                <span>
                  <span className="ci-title block">{latest.feeling_label || (spanish ? "Ver detalles" : "View details")}</span>
                  {latest.watch_for ? <span className="ci-note block mt-2" data-tone="rose">{latest.watch_for}</span>
                    : latest.highlight && <span className="ci-muted block mt-1">{latest.highlight}</span>}
                </span>
                <span className="ci-section ci-meta flex flex-wrap justify-between gap-1">
                  <span>{spanish ? "Registros" : "Saved check-ins"} <b>{reports.length}</b></span>
                  {averageEnergy !== null && <span>{spanish ? "Energía media" : "Avg. energy"} <b>{averageEnergy.toLocaleString(language)}/5</b></span>}
                </span>
              </button>
            ) : (
              <section className="ci-card ci-panel text-center">
                <span className="ci-icon mx-auto"><HeartPulse size={24} /></span>
                <h2 className="ci-title">{spanish ? "Sin registros guardados" : "No saved check-ins yet"}</h2>
                <p className="ci-muted">{spanish ? "Aquí verás tus informes de bienestar." : "Your saved wellbeing reports will appear here."}</p>
              </section>
            )}
            <button type="button" className="ci-primary" onClick={() => navigate("/health/check-in")}>
              {spanish ? "Registro rápido" : "Quick check-in"}
            </button>
            {reports.length > 1 && (
              <section>
                <h2 className="ci-label mb-2 px-1">{spanish ? "Anteriores" : "Earlier check-ins"}</h2>
                <div className="ci-card">
                  {reports.slice(1).map((report) => (
                    <button key={report.id} type="button" className="ci-row" onClick={() => open(report.id)}>
                      <span className="ci-icon" data-tone={report.watch_for ? "rose" : "lilac"}>
                        {report.watch_for ? <AlertTriangle size={20} aria-label={spanish ? "Ten en cuenta" : "Watch for"} /> : <CalendarDays size={19} />}
                      </span>
                      <span>
                        <span className="ci-label block">{report.feeling_label || (spanish ? "Registro" : "Check-in")}</span>
                        <span className="ci-meta">{checkinDate(report.completed_at, language)}</span>
                      </span>
                      <ChevronRight className="ci-chevron" size={18} />
                    </button>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
};

function ReportCard({
  report,
  language,
  name,
  gpProfile,
  onShare,
}: {
  report: CheckinHistoryReport;
  language: string;
  name: string;
  gpProfile?: { gpName?: string | null; gpPhone?: string | null; gpEmail?: string | null } | null;
  onShare: () => void;
}) {

  const spanish = language.startsWith("es");
  const navigate = useNavigate();
  const serviceActions = savedCheckinActionsWithGpContact(savedCheckinServiceActionsFor(report), gpProfile, { ...report, language }, name);
  const canShare = typeof navigator.share === "function";
  const ShareIcon = canShare ? Share2 : ClipboardList;
  const metrics = [
    [spanish ? "Energía" : "Energy", report.energy_level != null ? `${report.energy_level}/5` : null],
    [spanish ? "Sueño" : "Sleep", report.sleep_quality],
    [spanish ? "Ánimo" : "Mood", report.mood],
  ].filter(([, value]) => value);

  return (
    <>
      <CheckinReading result={report} date={checkinDate(report.completed_at, language)} spanish={spanish}>
        {metrics.length > 0 && (
          <dl className="ci-list flex flex-wrap text-center">
            {metrics.map(([label, value]) => (
              <div key={label} className="flex-1 min-w-[4.5rem] py-3 px-1">
                <dt className="ci-meta">{label}</dt>
                <dd className="font-bold">{prettyValue(value)}</dd>
              </div>
            ))}
          </dl>
        )}
      </CheckinReading>
      {serviceActions.length > 0 && (
        <section className="ci-card" data-testid={`checkin-history-actions-${report.id}`}>
          {serviceActions.map((action) => (
            <SavedCheckinActionButton
              key={action.key}
              action={spanish ? action : { ...action, title: englishTitles[action.key] ?? action.title }}
              onClick={() => {
                const destination = savedCheckinNavigationFor(report, name, action);
                navigate(destination.to, destination.state ? { state: destination.state } : undefined);
              }}
            />
          ))}
        </section>
      )}
      <button type="button" className="ci-primary" onClick={onShare}>
        <ShareIcon size={18} />{canShare ? (spanish ? "Compartir registro" : "Share check-in") : (spanish ? "Copiar registro" : "Copy check-in")}
      </button>
    </>
  );
}

function SavedCheckinActionButton({ action, onClick }: { action: SavedCheckinServiceAction; onClick: () => void }) {
  const Icon =
    action.key === "call_gp" ? PhoneCall :
    action.key === "email_gp" ? Mail :
    action.key === "care" ? Stethoscope :
    action.key === "appointment" ? CalendarDays :
    action.key === "ride" ? Car :
    action.key === "order" ? ShoppingBasket :
    action.key === "quote" ? Users :
    action.key === "symptom" ? ClipboardList :
    action.key === "vitals" ? Activity :
    Compass;
  const className = "ci-row ci-accent font-bold";

  if (action.href) {
    return (
      <a
        href={action.href}
        data-testid={`button-checkin-history-action-${action.key}`}
        className={className}
      >
        <Icon size={18} />
        <span>{action.title}</span>
      </a>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={`button-checkin-history-action-${action.key}`}
      className={className}
    >
      <Icon size={18} />
      <span>{action.title}</span>
    </button>
  );
}

function prettyValue(value: string | null) {
  if (!value) return "—";
  return value.replace(/_/g, " ").replace(/^\w/, (char) => char.toUpperCase());
}

export default CheckinHistoryScreen;
