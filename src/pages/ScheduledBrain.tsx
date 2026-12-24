import { useEffect, useRef, useState, Suspense } from "react";
import { WIRED } from "@/games/shared/BrainCoachProgramRunner";
import type { EngineStep } from "@/games/shared/engineSession";
import { setLanguage } from "@/i18n";

type Session = {
  session: string;
  language: string;
  steps: (EngineStep | { prompt: string; answer?: string | number })[];
};
const labels = {
  fr: [
    "Commencer",
    "Écouter",
    "Voir la réponse",
    "Continuer",
    "Séance terminée",
    "Lien expiré ou déjà utilisé.",
    "Réessayez dans un instant.",
  ],
  en: [
    "Start",
    "Listen",
    "Show answer",
    "Next",
    "Session complete",
    "Link expired or already used.",
    "Please try again shortly.",
  ],
  es: [
    "Empezar",
    "Escuchar",
    "Ver respuesta",
    "Continuar",
    "Sesión terminada",
    "Enlace caducado o ya utilizado.",
    "Inténtalo de nuevo en un momento.",
  ],
  de: [
    "Starten",
    "Anhören",
    "Antwort zeigen",
    "Weiter",
    "Einheit beendet",
    "Link abgelaufen oder bereits verwendet.",
    "Bitte gleich erneut versuchen.",
  ],
  pt: [
    "Começar",
    "Ouvir",
    "Ver resposta",
    "Continuar",
    "Sessão terminada",
    "Ligação expirada ou já utilizada.",
    "Tente novamente em breve.",
  ],
};
export default function ScheduledBrain({ ticket }: { ticket: string }) {
  const [data, setData] = useState<Session>(),
    [index, move] = useState(0),
    [shown, show] = useState(false);
  const busy = useRef(false),
    [status, statusOf] = useState(0);
  const lang = (data?.language ||
    navigator.language.slice(0, 2)) as keyof typeof labels;
  const l = labels[lang] || labels.en;
  useEffect(() => () => window.speechSynthesis?.cancel(), [index]);
  async function start() {
    if (busy.current) return;
    busy.current = true;
    statusOf(1);
    try {
      const r = await fetch("/api/public/brain/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticket }),
        credentials: "omit",
        redirect: "error",
      });
      if (!r.ok) {
        statusOf(r.status === 410 ? 5 : 6);
        return;
      }
      const value = await r.json();
      setLanguage(value.language);
      setData(value);
    } catch {
      statusOf(6);
    } finally {
      busy.current = false;
    }
  }
  const step = data?.steps[index];
  const next = () => {
    show(false);
    move(index + 1);
  };
  if (step && "activity_key" in step) {
    const Game = WIRED[step.activity_key];
    return (
      <Suspense fallback={<p>Brain Coach…</p>}>
        <Game
          key={index}
          engineStep={step}
          userId={data!.session}
          onEngineTrace={next}
          onExit={next}
        />
      </Suspense>
    );
  }
  const style = {
    borderRadius: 16,
    background: "#6725b8",
    color: "white",
    padding: "14px 22px",
    margin: 8,
  };
  return (
    <main
      lang={lang}
      style={{
        maxWidth: 620,
        margin: "12vh auto",
        padding: 24,
        textAlign: "center",
        fontSize: 21,
        color: "#351a53",
      }}
    >
      <h1 style={{ fontWeight: 700, fontSize: 32, marginBottom: 24 }}>
        Brain Coach
      </h1>
      {!data ? (
        <>
          {status >= 5 && <p role="status">{l[status]}</p>}
          {status !== 5 && (
            <button style={style} disabled={status === 1} onClick={start}>
              {status === 1 ? "…" : l[0]}
            </button>
          )}
        </>
      ) : step && "prompt" in step ? (
        <>
          <p>{step.prompt}</p>
          {"speechSynthesis" in window && (
            <button
              style={style}
              onClick={() => {
                speechSynthesis.cancel();
                const u = new SpeechSynthesisUtterance(step.prompt);
                u.lang = lang;
                speechSynthesis.speak(u);
              }}
            >
              {l[1]}
            </button>
          )}
          {step.answer != null && !shown ? (
            <button style={style} onClick={() => show(true)}>
              {l[2]}
            </button>
          ) : (
            <>
              <p>{step.answer}</p>
              <button style={style} onClick={next}>
                {l[3]}
              </button>
            </>
          )}
        </>
      ) : (
        <p>{l[4]}</p>
      )}
    </main>
  );
}
