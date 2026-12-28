import { useRef, useState } from "react";
import WellnessPlayer from "@/social/WellnessPlayer";
const copy = {
  en: [
    "Do you feel pain, dizziness or discomfort today?",
    "Yes",
    "No",
    "Please rest today.",
  ],
  fr: [
    "Avez-vous des douleurs, des vertiges ou un malaise aujourd’hui ?",
    "Oui",
    "Non",
    "Reposez-vous aujourd’hui.",
  ],
  es: ["¿Tienes dolor, mareos o malestar hoy?", "Sí", "No", "Descansa hoy."],
  de: [
    "Haben Sie heute Schmerzen, Schwindel oder Unwohlsein?",
    "Ja",
    "Nein",
    "Ruhen Sie sich heute aus.",
  ],
  pt: [
    "Sente dor, tonturas ou mal-estar hoje?",
    "Sim",
    "Não",
    "Descanse hoje.",
  ],
};
type Session = {
  language: keyof typeof copy;
  exercises: string[];
  position: string;
  pace: string;
  duration_seconds?: number;
};
export default function ScheduledWellness() {
  const [session, set] = useState<Session>(),
    [stage, go] = useState("ready"),
    lock = useRef(false);
  const locale = navigator.language.slice(0, 2) as keyof typeof copy;
  async function claim() {
    if (lock.current) return;
    lock.current = true;
    go("loading");
    const ticket = location.hash.slice(1);
    history.replaceState(null, "", location.pathname);
    try {
      const res = await fetch("/api/public/wellness/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticket }),
        credentials: "omit",
        redirect: "error",
        referrerPolicy: "no-referrer",
      });
      if (!res.ok) throw Error();
      const data: Session = await res.json();
      set(data);
      go("safety");
    } catch {
      go("expired");
    }
  }
  const t = copy[session?.language || locale] || copy.en;
  return (
    <main className="max-w-xl mx-auto p-6 text-xl space-y-5">
      <h1 className="font-bold text-3xl">VYVA · Wellness</h1>
      {stage === "ready" && (
        <button
          className="rounded-xl bg-violet-800 text-white px-6 py-4"
          onClick={claim}
        >
          ▶{" "}
          {{
            fr: "Ouvrir ma séance",
            es: "Abrir sesión",
            pt: "Abrir sessão",
            en: "Open session",
            de: "Einheit öffnen",
          }[locale] || "Open session"}
        </button>
      )}
      {stage === "loading" && "…"}
      {stage === "expired" && (
        <p>
          {{
            fr: "Lien expiré ou indisponible.",
            es: "Enlace caducado o no disponible.",
            pt: "Ligação expirada ou indisponível.",
            en: "Link expired or unavailable.",
            de: "Link abgelaufen oder nicht verfügbar.",
          }[locale] || "Link unavailable."}
        </p>
      )}
      {stage === "safety" && (
        <>
          <p>{t[0]}</p>
          <button
            className="rounded-xl p-4 bg-violet-100"
            onClick={() => go("rest")}
          >
            {t[1]}
          </button>{" "}
          <button
            className="rounded-xl p-4 bg-violet-100"
            onClick={() => go("play")}
          >
            {t[2]}
          </button>
        </>
      )}
      {stage === "rest" && <p>{t[3]}</p>}
      {stage === "play" && session && (
        <WellnessPlayer
          language={session.language}
          allowed={session.exercises}
          initial={session.exercises[0]}
          position={session.position}
          duration={session.duration_seconds}
          pace={session.pace}
        />
      )}
    </main>
  );
}
