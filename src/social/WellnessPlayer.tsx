import { useEffect, useMemo, useRef, useState } from "react";
import { controls, upright } from "@/lib/wellnessControl";
import { subscribeWellnessVoiceTools } from "@/lib/wellnessVoiceBridge";
import {
  getMovementExerciseCards,
  getMovementExerciseLanguage,
  getNarratedMovementGuide,
  getNarratedMovementStepVideo,
  getMovementStepVideo,
  MOVEMENT_EXERCISE_SESSIONS,
  isMovementExerciseCardId,
} from "./movementExercises";
const labels = {
  en: [
    "Start",
    "Pause",
    "Resume",
    "Stop",
    "I have stable support",
    "Tap Start to play",
    "Finished",
  ],
  fr: [
    "Démarrer",
    "Pause",
    "Reprendre",
    "Arrêter",
    "J’ai un appui stable",
    "Touchez Démarrer pour lire la vidéo",
    "Terminé",
  ],
  de: [
    "Start",
    "Pause",
    "Weiter",
    "Stopp",
    "Ich habe sicheren Halt",
    "Zum Abspielen Start drücken",
    "Fertig",
  ],
  es: [
    "Empezar",
    "Pausa",
    "Continuar",
    "Parar",
    "Tengo un apoyo estable",
    "Pulsa Empezar para reproducir",
    "Terminado",
  ],
  pt: [
    "Começar",
    "Pausa",
    "Continuar",
    "Parar",
    "Tenho um apoio estável",
    "Toque em Começar para reproduzir",
    "Concluído",
  ],
};
type Props = {
  language: string;
  notify?: (s: string) => void;
  allowed?: string[];
  position?: string;
  pace?: string;
  duration?: number;
  initial?: string;
};
export default function WellnessPlayer({
  language,
  notify,
  allowed,
  position = "both",
  pace,
  duration,
  initial,
}: Props) {
  const video = useRef<HTMLVideoElement>(null),
    ctl = useRef<ReturnType<typeof controls> | null>(null);
  const [view, set] = useState({ id: "", step: 0, state: "idle", text: "" }),
    [remaining, time] = useState(duration);
  const update = useRef(notify);
  update.current = notify;
  const lang = getMovementExerciseLanguage(language),
    copy = labels[lang as keyof typeof labels] || labels.en;
  const cards = useMemo(() => getMovementExerciseCards(lang), [lang]);
  const ids = useMemo(
    () =>
      (allowed ?? cards.map((c) => c.id)).filter(
        (k) => position !== "seated" || !upright.has(k),
      ),
    [allowed, cards, position],
  );
  const connected = Boolean(notify);
  const send = (s: string) => {
    try {
      update.current?.(s);
    } catch {
      /* disconnected conversation */
    }
  };
  useEffect(() => {
    const v = video.current!;
    const c = controls(
      v,
      cards,
      ids,
      position,
      (id, step, state) => {
        if (!isMovementExerciseCardId(id)) return;
        const session = MOVEMENT_EXERCISE_SESSIONS[id],
          motion = session.visuals[step];
        const full = getNarratedMovementGuide(id, lang);
        const audio =
          full?.video || getNarratedMovementStepVideo(id, step, motion, lang);
        if (state === "selected") {
          v.src = audio || getMovementStepVideo(id, step, motion);
          v.muted = !audio;
          v.playbackRate =
            pace === "very_gentle" ? 0.8 : pace === "gentle" ? 0.9 : 1;
        }
        set({
          id,
          step,
          state,
          text: full?.instruction || session.steps[lang][step],
        });
      },
      send,
    );
    ctl.current = c;
    const off = connected ? subscribeWellnessVoiceTools(c.handle) : undefined;
    if (initial)
      void c.handle("select_wellness_routine", { routine_id: initial });
    return () => {
      off?.();
      c.close();
      ctl.current = null;
    };
  }, [cards, ids, lang, position, pace, initial, connected]);
  const { id, state, text, step } = view,
    playing = state === "playing";
  useEffect(() => {
    if (!playing || !duration) return;
    const timer = setInterval(
      () => time((t) => Math.max(0, (t ?? duration) - 1)),
      1000,
    );
    return () => clearInterval(timer);
  }, [playing, duration]);
  useEffect(() => {
    if (remaining === 0) void ctl.current?.handle("stop_wellness_routine");
  }, [remaining]);
  const hidden = !id || state === "stopped";
  const choose = (routine_id: string) =>
    ctl.current?.handle("select_wellness_routine", { routine_id });
  const begin = () =>
    ctl.current?.handle("start_wellness_routine", { routine_id: id });
  return (
    <div className="space-y-3 text-slate-900">
      {allowed &&
        remaining !== 0 &&
        cards
          .filter((c) => ids.includes(c.id))
          .map((c) => (
            <button
              key={c.id}
              onClick={() => choose(c.id)}
              className="m-1 rounded-xl p-3 bg-violet-100"
            >
              {c.title}
            </button>
          ))}
      {remaining === 0 && <p role="status">{copy[6]}</p>}
      <div
        hidden={hidden}
        className={
          notify ? "fixed inset-0 z-[100] bg-white overflow-auto p-5" : "py-2"
        }
      >
        <div className="mx-auto max-w-xl space-y-3">
          <div className="flex items-center justify-between">
            <strong>{cards.find((c) => c.id === id)?.title}</strong>
            <button
              className="rounded-xl bg-red-800 text-white px-5 py-3"
              onClick={() => ctl.current?.handle("stop_wellness_routine")}
            >
              {copy[3]}
            </button>
          </div>
          <video
            ref={video}
            className="w-full max-h-[45vh] rounded-xl bg-black"
            playsInline
            preload="metadata"
            onEnded={() => {
              if (isMovementExerciseCardId(id))
                void ctl.current?.advance(
                  !!getNarratedMovementGuide(id, lang) ||
                    step + 1 >= MOVEMENT_EXERCISE_SESSIONS[id].visuals.length,
                );
            }}
          />
          <p aria-live="polite">{text}</p>
          {remaining != null && (
            <p>
              {Math.floor(remaining / 60)}:
              {String(remaining % 60).padStart(2, "0")}
            </p>
          )}
          {state === "blocked" && <p role="alert">{copy[5]}</p>}
          {state === "finished" && <p>{copy[6]}</p>}
          <button
            className="rounded-xl bg-violet-800 text-white px-6 py-3"
            onClick={() => {
              if (playing) void ctl.current?.handle("pause_wellness_routine");
              else if (state === "paused" || state === "blocked")
                void ctl.current?.handle("resume_wellness_routine");
              else {
                if (upright.has(id)) ctl.current?.confirmSupport();
                void begin();
              }
            }}
          >
            {playing
              ? copy[1]
              : state === "paused" || state === "blocked"
                ? copy[2]
                : upright.has(id)
                  ? copy[4] + " · " + copy[0]
                  : copy[0]}
          </button>
        </div>
      </div>
    </div>
  );
}
