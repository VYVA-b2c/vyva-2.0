import { AlertTriangle, HeartPulse, Sparkles } from "lucide-react";
import type { ReactNode } from "react";
import "./checkins.css";

const stateLabels = {
  excellent: ["Very well", "Muy bien"],
  good: ["Steady", "Estable"],
  moderate: ["Moderate", "Moderado"],
  tired: ["Tired", "Cansancio"],
  low: ["Needs attention", "Requiere atención"],
};

type Reading = {
  overall_state?: keyof typeof stateLabels | null;
  feeling_label?: string | null;
  watch_for?: string | null;
  vyva_reading?: string | null;
  highlight?: string | null;
  why_today?: string | null;
  personal_plan?: string | null;
  right_now?: string[];
  today_actions?: string[];
  app_suggestion?: string | null;
};

export function checkinDate(value: string | undefined, language: string) {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" }).format(date);
}

export function CheckinReading({ result, date, spanish, children }: {
  result: Reading;
  date: string;
  spanish: boolean;
  children?: ReactNode;
}) {
  const state = result.overall_state && stateLabels[result.overall_state]?.[spanish ? 1 : 0];
  const sections = [
    { title: spanish ? "Por qué hoy" : "Why today", items: [result.why_today] },
    { title: spanish ? "Plan personal" : "Personal plan", items: [result.personal_plan] },
    { title: spanish ? "Ahora" : "Right now", items: result.right_now },
    { title: spanish ? "Para hoy" : "For today", items: result.today_actions },
    { title: spanish ? "Siguiente paso" : "Next step", items: [result.app_suggestion] },
  ];

  return (
    <section className="ci-card ci-panel">
      <div className="flex items-start gap-3">
        <span className="ci-icon"><HeartPulse size={23} /></span>
        <div>
          <h2 className="ci-title">{result.feeling_label || state || (spanish ? "Bienestar" : "Wellbeing")}</h2>
          <p className="ci-meta mt-1">{date}</p>
          {result.feeling_label && state && state !== result.feeling_label && <p className="ci-accent font-bold">{state}</p>}
        </div>
      </div>
      {result.watch_for && (
        <div className="ci-note" data-tone="rose">
          <h3 className="flex items-center gap-2 font-bold"><AlertTriangle size={18} />{spanish ? "Ten en cuenta" : "Watch for"}</h3>
          <p>{result.watch_for}</p>
        </div>
      )}
      {result.vyva_reading && <p>{result.vyva_reading}</p>}
      {children}
      {result.highlight && result.highlight !== result.vyva_reading && (
        <div className="ci-note flex items-start gap-2"><Sparkles size={18} className="shrink-0 mt-1" /><p>{result.highlight}</p></div>
      )}
      {sections.map(({ title, items }) => {
        const lines = items?.filter(Boolean);
        if (!lines?.length) return null;
        return (
          <section key={title} className="ci-section">
            <h3 className="ci-label mb-1">{title}</h3>
            {lines.length === 1 ? <p>{lines[0]}</p> : (
              <ul className="list-disc pl-5 space-y-1">
                {lines.map((item, index) => <li key={index}>{item}</li>)}
              </ul>
            )}
          </section>
        );
      })}
    </section>
  );
}
