import { extraCopy } from "../../shared/thinkTouch";
import React, { useState, useEffect, useRef } from "react";
import { useParams } from "react-router-dom";
import { Shapes, ListOrdered, Hand, ArrowLeftRight, Calculator, Lightbulb } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useBrainCoachNavigate } from "@/hooks/useBrainCoachNavigate";
import { apiFetch, queryClient } from "@/lib/queryClient";
import { useLanguage } from "@/i18n";
import { BrainCoachActivityShell } from "@/components/brain/BrainCoachFlowShell";
import ExecutiveFunctionPage from "@/games/ExecutiveFunctionPage";
import { getBrainCoachActivity } from "@/games/brainCoachCatalog";
import {
  CoachIntro,
  CoachCue,
  coachActionClass,
} from "@/games/shared/CoachIntro";
import BrainGameCompletionDialog from "@/games/shared/BrainGameCompletionDialog";

const hubPath = "/brain-coach/think";
const games = [
  {
    key: "odd_one_out_touch",
    slug: "odd-one-out",
    icon: Shapes,
    accent: "dot",
  },
  {
    key: "number_sequence_touch",
    slug: "number-sequences",
    icon: ListOrdered,
    accent: "step",
  },
  { key: "opposites_touch", slug: "opposites", icon: ArrowLeftRight, accent: "dot" },
  { key: "mental_arithmetic_touch", slug: "mental-arithmetic", icon: Calculator, accent: "step" },
  { key: "riddles_touch", slug: "riddles", icon: Lightbulb, accent: "dot" },
];
const words = {
  en: [
    "Find the word that doesn’t fit.",
    "Find the pattern and tap the next number.",
    "Five rounds. Take your time.",
    "Result saved to your Brain Coach report.",
    "Round complete",
    "Correct",
    "Next level",
    "Play again",
    "Choose another game",
    "This activity is unavailable.",
    "Try again",
  ],
  de: [
    "Finde das Wort, das nicht passt.",
    "Erkenne das Muster und tippe auf die nächste Zahl.",
    "Fünf Runden. Lass dir Zeit.",
    "Ergebnis im Brain-Coach-Bericht gespeichert.",
    "Runde beendet",
    "Richtig",
    "Nächste Stufe",
    "Noch einmal spielen",
    "Anderes Spiel wählen",
    "Diese Aktivität ist nicht verfügbar.",
    "Erneut versuchen",
  ],
  es: [
    "Encuentra la palabra que no encaja.",
    "Descubre el patrón y toca el número siguiente.",
    "Cinco rondas. Tómate tu tiempo.",
    "Resultado guardado en tu informe de Brain Coach.",
    "Ronda completada",
    "Aciertos",
    "Siguiente nivel",
    "Volver a jugar",
    "Elegir otro juego",
    "Esta actividad no está disponible.",
    "Reintentar",
  ],
  fr: [
    "Trouvez le mot qui ne va pas avec les autres.",
    "Repérez la règle et touchez le nombre suivant.",
    "Cinq manches. Prenez votre temps.",
    "Résultat enregistré dans votre rapport Brain Coach.",
    "Partie terminée",
    "Bonnes réponses",
    "Niveau suivant",
    "Rejouer",
    "Choisir un autre jeu",
    "Cette activité est indisponible.",
    "Réessayer",
  ],
  pt: [
    "Encontre a palavra que não combina com as outras.",
    "Descubra o padrão e toque no número seguinte.",
    "Cinco rondas. Jogue ao seu ritmo.",
    "Resultado guardado no seu relatório do Brain Coach.",
    "Ronda concluída",
    "Respostas certas",
    "Nível seguinte",
    "Jogar novamente",
    "Escolher outro jogo",
    "Esta atividade não está disponível.",
    "Tentar novamente",
  ],
};
async function request(body) {
  const res = await apiFetch("/api/touch-pilot", {
    method: "POST",
    cache: "no-store",
    body: JSON.stringify(body),
  });
  if (!res.ok)
    throw Object.assign(Error("Unavailable"), { status: res.status });
  return res.json();
}
export default function TouchPilot({ hub = false }) {
  const { language } = useLanguage(),
    { user } = useAuth(),
    { game } = useParams();
  return (
    <Practice
      key={JSON.stringify([user?.id, language, hub, game])}
      user={user}
      lang={language}
      hub={hub}
      game={game}
    />
  );
}
function Practice({ user, lang, hub, game }) {
  const navigate = useBrainCoachNavigate(),
    { t } = useLanguage();
  const [items, setItems] = useState(null),
    [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0),
    [level, setLevel] = useState(1);
  const [highest, setHighest] = useState(1);
  const [active, setActive] = useState(null),
    [result, setResult] = useState(null);
  const focus = useRef(null),
    generation = useRef(0);
  const previous = useRef([]);
  const started = useRef(new Map());
  const info = games.find((g) => g.slug === game);
  const copy = words[lang];
  const exit = () => navigate(hubPath, { replace: true });
  useEffect(() => {
    if (!user?.id || !copy || (!hub && !info)) {
      setError(true);
      return;
    }
    const n = ++generation.current;
    Promise.all([
      request({ action: "list" }),
      hub ? { level: 1 } : request({ action: "resume", activityKey: info.key }),
    ]).then(([rows, progress]) => {
        if (n !== generation.current) return;
        if (!Array.isArray(rows) || !Number.isInteger(progress.level) ||
            progress.level < 1 || progress.level > 5) throw Error();
        previous.current = progress.previous ?? [];
        setLevel(progress.level);
        setHighest(progress.level);
        setItems(
          rows.filter(
            (i) =>
              i.language === lang && games.some((g) => g.key === i.activityKey),
          ),
        );
      })
      .catch(() => {
        if (n === generation.current) setError(true);
      });
    return () => {
      generation.current++;
    };
  }, [user?.id, lang, hub, info, copy]);
  const available = (g, l) =>
    items?.filter((i) => i.activityKey === g?.key && i.level === l) || [];
  const options = available(info, level),
    item = options[attempt % options.length];
  const title =
    item?.title ?? t("mindMemory.cards.improveThinking", "Think & Plan");
  const [
    odd,
    numeric,
    rounds,
    notice,
    done,
    right,
    next,
    replay,
    another,
    failed,
  ] = copy || words.en;
  const describeGame = g => extraCopy(lang, g?.key)?.[1] ?? (g === games[0] ? odd : numeric);
  const desc = describeGame(info);
  const phase = error
    ? "error"
    : result
      ? "result"
      : active === "loading"
        ? "loading"
        : active
          ? "play"
          : !items
            ? "loading"
            : !item
              ? "error"
              : "intro";
  useEffect(() => {
    if (!hub && phase !== "play") focus.current?.focus();
  }, [phase, hub, level, attempt]);
  if (hub) {
    const extra = games.flatMap((g) => {
      const first = available(g, 1)[0];
      if (!first) return [];
      const prefix = "touchPilot." + g.slug;
      return [
        {
          ...getBrainCoachActivity("category_sort"),
          id: g.key,
          runner: { type: "component", componentId: g.slug },
          route: hubPath + "/play/" + g.slug,
          testId: "brain-coach-activity-" + g.slug,
          titleKey: prefix + ".name",
          title: first.title,
          descriptionKey: prefix + ".description",
          description: describeGame(g),
          trainsKey: prefix + ".skill",
          trains: describeGame(g),
          durationKey: prefix + ".duration",
          duration: "2 min",
          icon: g.icon,
          iconAccent: g.accent,
          progression: { kind: "levels", maxLevel: 5 },
        },
      ];
    });
    return <ExecutiveFunctionPage extra={extra} />;
  }
  async function start() {
    const n = ++generation.current;
    setActive("loading");
    try {
      let selected = item;
      const rotate = extraCopy(lang, info.key) && options.length > 1;
      const cursor = JSON.stringify(["think-rotation-v2", user.id, info.key, lang, level]);
      if (rotate) {
        const saved = previous.current.find(p => p.language === lang && p.level === level);
        let last = started.current.get(cursor);
        try {
          const local = JSON.parse(localStorage.getItem(cursor) || "null");
          if (local && (!last || local.at > last.at)) last = local;
        } catch { /* Storage is optional. */ }
        const id = saved && (!last || Date.parse(saved.at) > last.at) ? saved.id : last?.id;
        selected = options[(options.findIndex(o => o.id === id) + 1) % options.length];
      }
      const x = await request({ action: "start", id: selected.id });
      if (n !== generation.current) return;
      if (
        !x.attempt || x.step.content.id !== selected.id ||
        x.step.content.language !== lang ||
        x.step.activity_key !== info.key ||
        x.step.level !== level
      )
        throw Error();
      if (rotate) {
        const marker = { id: selected.id, at: Date.now() };
        started.current.set(cursor, marker);
        try { localStorage.setItem(cursor, JSON.stringify(marker)); } catch { /* In-memory fallback. */ }
      }
      if (extraCopy(lang, info.key)) {
        // Vary replay order without changing the signed round or choice IDs.
        for (const { choices } of x.step.content.payload.rounds) {
          for (let i = choices.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [choices[i], choices[j]] = [choices[j], choices[i]];
          }
        }
      }
      setActive(x);
    } catch {
      if (n === generation.current) setError(true);
    }
  }
  async function score(trace) {
    const n = generation.current;
    try {
      const x = await request({
        action: "finish",
        attempt: active.attempt,
        id: active.step.content.id,
        proof: active.proof,
        expires: active.expires,
        trace,
      });
      if (!x.saved) throw Error();
      void queryClient.invalidateQueries({ queryKey: ["/api/games/progress"] });
      void queryClient.invalidateQueries({ queryKey: ["/api/games/sessions"] });
      if (n === generation.current) setResult(x);
    } catch (e) {
      if (e.status === 401 || e.status === 404) {
        if (n === generation.current) setError(true);
        return;
      }
      throw e;
    }
  }
  function restart(up) {
    setActive(null);
    setResult(null);
    setAttempt(up ? 0 : attempt + 1);
    if (up) {
      setLevel(level + 1);
      setHighest(previous => Math.max(previous, level + 1));
    }
  }
  const promote =
    result?.accuracy >= 0.75 &&
    level < 5 &&
    available(info, level + 1).length > 0;
  const scene =
    "brain_coach.activity_session.improve_thinking." +
    (info?.key ?? "practice");
  const Icon = info?.icon || Shapes;
  return (
    <BrainCoachActivityShell
      title={title}
      backLabel={t("common.back", "Back")}
      onBack={exit}
      appearance="light"
      action={<span />}
      presentationId={scene + "." + phase + ".touch"}
      sceneId={scene}
      sceneKind={phase === "intro" ? "intro" : "activity"}
      sceneLayout={phase === "intro" ? "rule_preview" : "game"}
      frameClassName="[&_h1]:whitespace-normal [&_h1]:break-words"
    >
      <div
        lang={lang}
        ref={focus}
        tabIndex={-1}
        className="outline-none"
        aria-label={phase === "result" ? done : title}
        role="group"
      >
        {phase === "loading" ? (
          <p role="status" className="text-center">
            …
          </p>
        ) : phase === "error" ? (
          <div className="mx-auto max-w-md space-y-5 text-center">
            <p role="alert">{failed}</p>
            <button className={coachActionClass} onClick={exit}>
              {t("common.back", "Back")}
            </button>
          </div>
        ) : phase === "intro" ? (
          <CoachIntro
            level={level}
            action={t("common.start", "Start")}
            onStart={start}
            startTestId="touch-start"
            secondary={highest > 1 && (
              <div role="group" aria-label={t("common.level", "Level")} className="mt-4 flex flex-wrap justify-center gap-2">
                {Array.from({ length: highest }, (_, index) => index + 1).map(value => (
                  <button
                    key={value}
                    type="button"
                    aria-label={t("common.level", "Level") + " " + value}
                    aria-pressed={value === level}
                    onClick={() => { setLevel(value); setAttempt(0); }}
                    className={"min-h-12 min-w-12 rounded-full border border-[#6B21A8] text-lg font-bold focus-visible:ring-4 " +
                      (value === level ? "bg-[#6B21A8] text-white" : "bg-white text-[#6B21A8]")}
                  >
                    {value}
                  </button>
                ))}
              </div>
            )}
          >
            <CoachCue icon={<Icon aria-hidden="true" />}>{desc}</CoachCue>
            <CoachCue icon={<Hand aria-hidden="true" />} gold>
              {rounds}
            </CoachCue>
          </CoachIntro>
        ) : phase === "result" ? (
          <BrainGameCompletionDialog
            embedded
            appearance="light"
            gameName={title}
            title={done}
            metrics={[
              { label: right, value: result.correct + " / " + result.total },
            ]}
            nextLevelLabel={next}
            onNextLevel={promote ? () => restart(true) : null}
            replayLabel={replay}
            onReplay={() => restart(false)}
            anotherLabel={another}
            onAnother={exit}
            notice={notice}
          />
        ) : (
          <Questions engineStep={active.step} onEngineTrace={score} />
        )}
      </div>
    </BrainCoachActivityShell>
  );
}
function Questions({ engineStep: s, onEngineTrace }) {
  const { rounds, prompt } = s.content.payload;
  const retry = ({
    en: "Save unconfirmed. Tap to retry.",
    de: "Speichern nicht bestätigt. Erneut versuchen.",
    es: "No se pudo confirmar el guardado. Reintentar.",
    fr: "Enregistrement non confirmé. Réessayer.",
    pt: "Não foi possível confirmar o registo. Tentar novamente.",
  })[s.content.language];
  const [choices, setChoices] = useState([]);
  const [status, setStatus] = useState("open");
  const pending = useRef(false);
  const heading = useRef(null);
  const retryButton = useRef(null);
  React.useLayoutEffect(() => {
    if (status === "retry") retryButton.current?.focus();
    else if (status === "open") heading.current?.focus();
  }, [status, choices.length]);
  const round = rounds[Math.min(choices.length, rounds.length - 1)];
  async function submit(trace) {
    if (pending.current) return;
    pending.current = true;
    setStatus("saving");
    try {
      await onEngineTrace({
        step_index: s.step_index,
        content_id: s.content.id,
        content_version: s.content.content_version,
        choices: trace,
      });
    } catch {
      pending.current = false;
      setStatus("retry");
    }
  }
  function choose(id) {
    if (status !== "open" || pending.current) return;
    const next = [...choices, { round_id: round.id, choice_id: id }];
    setChoices(next);
    if (next.length === rounds.length) void submit(next);
  }
  return (
    <div
      className="mx-auto w-full max-w-[500px] space-y-4 text-center text-xl"
      lang={s.content.language}
    >
      <div
        className="h-2 overflow-hidden rounded-full bg-[#EDE6F4]"
        aria-hidden="true"
      >
        <div
          className="h-full bg-[#6B21A8]"
          style={{
            width:
              (Math.min(choices.length + 1, rounds.length) / rounds.length) *
                100 +
              "%",
          }}
        />
      </div>
      <div
        className="rounded-[22px] border border-[#E7D8F3] bg-[#F3E8FF] p-4 shadow-vyva-card"
        aria-live="polite"
        aria-atomic="true"
      >
        <p>
          {Math.min(choices.length + 1, rounds.length)} / {rounds.length}
        </p>
        <h2
          ref={heading}
          tabIndex={-1}
          className="font-display text-[22px] font-bold leading-tight [overflow-wrap:anywhere]"
        >
          {round.question ?? prompt}
        </h2>
        {round.series && (
          <p className="mt-3 text-2xl font-extrabold tabular-nums">
            {round.series.join(", ")} …
          </p>
        )}
      </div>
      {status === "retry" ? (
        <button
          type="button"
          className="min-h-14 w-full underline"
          ref={retryButton}
          onClick={() => submit(choices)}
        >
          {retry}
        </button>
      ) : (
        <div className="grid grid-cols-1 gap-3" aria-busy={status === "saving"}>
          {round.choices.map((c) => (
            <button
              type="button"
              key={round.id + ":" + c.id}
              disabled={status !== "open"}
              onClick={() => choose(c.id)}
              className="min-h-14 min-w-0 w-full [overflow-wrap:anywhere] rounded-2xl border border-[#E7D8F3] bg-white p-4 font-bold text-[#6B21A8] shadow-vyva-card active:bg-[#F3E8FF] focus-visible:ring-4 disabled:opacity-60"
            >
              {c.value}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
