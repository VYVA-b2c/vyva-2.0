import { useMemo } from "react";
import { CheckinReading, checkinDate } from "@/components/CheckinReading";
import { useHomeMasterTheme } from "@/hooks/useHomeMasterTheme";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, CalendarDays, Car, Loader2, ShoppingBasket, Stethoscope, Users } from "lucide-react";

type SharedCheckinResult = {
  feeling_label?: string;
  overall_state?: "excellent" | "good" | "moderate" | "tired" | "low";
  vyva_reading?: string;
  why_today?: string | null;
  trend_note?: string | null;
  personal_plan?: string | null;
  app_suggestion?: string | null;
  right_now?: string[];
  today_actions?: string[];
  highlight?: string;
  flag_caregiver?: boolean;
  watch_for?: string | null;
};

type SharedCheckinPayload = {
  report: {
    name?: string;
    language?: string;
    result?: SharedCheckinResult;
    text?: string;
  };
  created_at?: string;
  expires_at?: string;
};

type SharedCheckinServiceAction = {
  key: "doctor_help" | "appointment" | "ride" | "order" | "quote";
  label: string;
  description: string;
  to: "/health/doctor" | "/concierge" | "/concierge/shopping";
  state: unknown;
};

function listItems(items?: string[]) {
  return (items ?? []).filter(Boolean).slice(0, 4);
}

function normalizeSharedText(text: string) {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function sharedCheckinContext(result: SharedCheckinResult, name: string, language = "es") {
  const rightNow = listItems(result.right_now).map((item) => `- ${item}`).join("\n");
  const today = listItems(result.today_actions).map((item) => `- ${item}`).join("\n");

  return [
    language === "es" ? `Informe VYVA compartido para ${name}` : `Shared VYVA report for ${name}`,
    result.feeling_label ? `Status: ${result.feeling_label}` : "",
    result.vyva_reading ? `Reading: ${result.vyva_reading}` : "",
    result.highlight ? `Important: ${result.highlight}` : "",
    result.watch_for ? `Watch for: ${result.watch_for}` : "",
    rightNow ? `Right now:\n${rightNow}` : "",
    today ? `For today:\n${today}` : "",
  ].filter(Boolean).join("\n");
}

export function sharedCheckinServiceActionsFor(result: SharedCheckinResult, name: string, language = "es"): SharedCheckinServiceAction[] {
  const text = normalizeSharedText([
    result.feeling_label ?? "",
    result.vyva_reading ?? "",
    result.highlight ?? "",
    result.watch_for ?? "",
    result.app_suggestion ?? "",
    ...(result.right_now ?? []),
    ...(result.today_actions ?? []),
  ].join(" "));
  const needsCare =
    Boolean(result.flag_caregiver || result.watch_for)
    || /\b(doctor|medic|medical|clinician|clinic|hospital|urgent|emergency|chest|pain|breath|fall|faint|confusion|medico|medica|clinica|hospital|urgente|emergencia|pecho|dolor|respirar|caida|confusion)\b/.test(text);
  const needsOrder = /\b(hydrat|water|fluids|electrolyte|pharmacy|delivery|groceries|order|agua|liquidos|electrolitos|farmacia|entrega|compra|pedido|domicilio)\b/.test(text);
  const needsQuote = /\b(someone stay|stay with you|not be alone|home care|home help|support at home|companion|quote|acompan|no estar solo|no estes solo|ayuda en casa|apoyo en casa|cuidador|cuidadora|presupuesto)\b/.test(text);

  if (!needsCare && !needsOrder && !needsQuote) return [];

  const context = sharedCheckinContext(result, name, language);
  const isSpanish = language.startsWith("es");
  const actions: SharedCheckinServiceAction[] = [];
  if (needsCare) {
    actions.push({
      key: "doctor_help",
      label: isSpanish ? "Hablar con doctor" : "Doctor help",
      description: isSpanish ? "Abrir ayuda medica con este informe." : "Open doctor support with this report.",
      to: "/health/doctor",
      state: {
        autoStartVoice: true,
        latestSymptomReport: context,
        source: "shared_checkin",
      },
    });
    actions.push({
      key: "appointment",
      label: isSpanish ? "Pedir cita" : "Book appointment",
      description: isSpanish ? "Preparar una cita para confirmar." : "Prepare an appointment to confirm.",
      to: "/concierge",
      state: {
        conciergePrefill: {
          kind: "appointment",
          message: isSpanish
            ? `Ayudame a preparar una cita de atencion basada en este informe compartido de VYVA. Confirma conmigo antes de reservar.\n\n${context}`
            : `Please help me schedule a care appointment based on this shared VYVA report. Ask me to confirm before booking.\n\n${context}`,
          source: "shared_checkin",
        },
      },
    });
    actions.push({
      key: "ride",
      label: isSpanish ? "Buscar transporte" : "Find transport",
      description: isSpanish ? "Comparar opciones seguras si hace falta." : "Compare safe transport options if needed.",
      to: "/concierge",
      state: {
        conciergePrefill: {
          kind: "ride",
          message: isSpanish
            ? `Ayudame a preparar transporte seguro para atencion basada en este informe compartido de VYVA. Confirma conmigo antes de reservar.\n\n${context}`
            : `Please help me find safe transport options for care based on this shared VYVA report. Ask me to confirm before contacting anyone.\n\n${context}`,
          source: "shared_checkin",
        },
      },
    });
  }

  if (needsOrder) {
    actions.push({
      key: "order",
      label: isSpanish ? "Pedir entrega" : "Order delivery",
      description: isSpanish ? "Preparar compra o farmacia a domicilio." : "Prepare grocery or pharmacy delivery.",
      to: "/concierge/shopping",
      state: {
        shoppingPrefill: {
          needText: isSpanish
            ? `Ayudame a preparar compra o farmacia a domicilio basada en este informe compartido de VYVA. Confirma conmigo antes de pedir o pagar.\n\n${context}`
            : `Please help me prepare grocery or pharmacy delivery based on this shared VYVA report. Ask me to confirm before ordering or paying.\n\n${context}`,
          category: "groceries",
          priorities: ["delivery", "simplicity", "safety"],
        },
      },
    });
  }

  if (needsQuote) {
    actions.push({
      key: "quote",
      label: isSpanish ? "Ayuda en casa" : "Home help",
      description: isSpanish ? "Pedir presupuesto para apoyo o compania." : "Request a quote for support or company.",
      to: "/concierge",
      state: {
        conciergePrefill: {
          kind: "home_care_quote",
          message: isSpanish
            ? `Ayudame a pedir presupuesto para apoyo o compania en casa basado en este informe compartido de VYVA. Confirma conmigo antes de solicitar nada.\n\n${context}`
            : `Please help me request a quote for companion or home support based on this shared VYVA report. Ask me to confirm before requesting anything.\n\n${context}`,
          source: "shared_checkin",
        },
      },
    });
  }

  return actions;
}

const SharedCheckinReport = () => {
  const navigate = useNavigate();
  const token = window.location.pathname.split("/").pop() ?? "";
  const { data, isLoading, isError } = useQuery<SharedCheckinPayload>({
    queryKey: [`/api/checkins/shared/${token}`],
    queryFn: async () => {
      const res = await fetch(`/api/checkins/shared/${token}`);
      if (!res.ok) throw new Error("Report not found");
      return res.json();
    },
    retry: false,
  });

  const report = data?.report;
  const result = useMemo(() => report?.result ?? {}, [report?.result]);
  const { isDark } = useHomeMasterTheme();
  const spanish = (report?.language || document.documentElement.lang || navigator.language).toLowerCase().startsWith("es");
  const language = spanish ? "es" : "en";
  const name = report?.name || (spanish ? "la persona" : "the person");
  const medicalNote = language === "es"
    ? "Este informe es orientativo y no sustituye una valoración médica."
    : "This report is for guidance and does not replace medical assessment.";
  const serviceActions = useMemo(
    () => sharedCheckinServiceActionsFor(result, name, language),
    [language, name, result],
  );


  return (
    <main className="checkin-ui ci-public" data-home-master-theme={isDark ? "dark" : "light"}>
      <article className="ci-frame">
        <header className="text-center">
          <p className="ci-accent font-bold">{spanish ? "Informe compartido de VYVA" : "Shared VYVA report"}</p>
          <h1 className="ci-title mt-1">{report?.name || (spanish ? "Bienestar" : "Wellbeing check-in")}</h1>
        </header>
        {isLoading ? (
          <p className="ci-link" role="status"><Loader2 className="animate-spin" />{spanish ? "Preparando informe…" : "Loading report…"}</p>
        ) : isError || !report ? (
          <section className="ci-card ci-panel text-center" role="alert">
            <AlertTriangle className="mx-auto" />
            <h2 className="ci-label">{spanish ? "Informe no disponible" : "Report unavailable"}</h2>
            <p>{spanish ? "El enlace puede ser incorrecto o haber caducado." : "This link may be incorrect or expired."}</p>
          </section>
        ) : (
          <>
            <CheckinReading result={result} date={checkinDate(data?.created_at, language)} spanish={spanish} />
            {serviceActions.length > 0 && (
              <section className="ci-card ci-panel" data-testid="shared-checkin-service-actions">
                <h2 className="ci-label">{spanish ? "Servicios de VYVA" : "VYVA services"}</h2>
                {serviceActions.map((action) => {
                  const Icon = action.key === "doctor_help" ? Stethoscope : action.key === "appointment" ? CalendarDays : action.key === "ride" ? Car : action.key === "order" ? ShoppingBasket : Users;
                  return (
                    <button key={action.key} type="button" className="ci-choice" data-testid={`button-shared-checkin-service-${action.key}`}
                      onClick={() => navigate(action.to, { state: action.state })}>
                      <Icon size={20} className="ci-accent shrink-0" />
                      <span>
                        <span className="ci-label block">{action.label}</span>
                        <span className="ci-meta">{action.description}</span>
                      </span>
                    </button>
                  );
                })}
              </section>
            )}
            <footer className="ci-meta text-center px-2">{medicalNote}</footer>
          </>
        )}
      </article>
    </main>
  );
};

export default SharedCheckinReport;
