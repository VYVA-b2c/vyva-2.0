import { TrendNote } from "./TrendNote";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Mic, Hand, Layers } from "lucide-react";
import { GameHistory } from "./GameHistory";
import { getBrainCoachActivity } from "@/games/brainCoachCatalog";
import { activityLabel } from "@/lib/brainCoachReport";
import { scheduledBrainCopy } from "./scheduledBrainCopy";
import type { ExerciseMode, ExerciseResults } from "../../shared/exerciseResults";

const copy = {
  it: ["Risultati degli esercizi", "Tocco", "Voce", "Misto", "Livello", "Solo partecipazione", "Senza punteggio", "In revisione", "Ultimo turno comparabile", "Mostra altro", "Nessun esercizio completato.", "Solo risultati recenti", "Risultati non disponibili. Riprova"],
  en: ["Exercise results", "Touch", "Voice", "Mixed", "Level", "Participation only", "No score", "Under review", "Previous comparable round", "Show more", "No completed exercises yet.", "Recent results only", "Results unavailable. Try again"],
  es: ["Resultados por ejercicio", "Táctil", "Voz", "Mixto", "Nivel", "Solo participación", "Sin puntuación", "En revisión", "Ronda comparable anterior", "Ver más", "Aún no hay ejercicios completados.", "Solo resultados recientes", "Resultados no disponibles. Reintentar"],
  fr: ["Résultats par exercice", "Tactile", "Voix", "Mixte", "Niveau", "Participation uniquement", "Sans score", "En attente de validation", "Dernier essai comparable", "Voir plus", "Aucun exercice terminé pour le moment.", "Résultats récents uniquement", "Résultats indisponibles. Réessayer"],
  de: ["Ergebnisse nach Übung", "Touch", "Sprache", "Gemischt", "Stufe", "Nur Teilnahme", "Ohne Wertung", "In Prüfung", "Vorherige vergleichbare Runde", "Mehr anzeigen", "Noch keine Übung abgeschlossen.", "Nur neueste Ergebnisse", "Ergebnisse nicht verfügbar. Erneut versuchen"],
  pt: ["Resultados por exercício", "Toque", "Voz", "Misto", "Nível", "Apenas participação", "Sem pontuação", "Em análise", "Última ronda comparável", "Ver mais", "Ainda não há exercícios concluídos.", "Apenas resultados recentes", "Resultados indisponíveis. Tentar novamente"],
};

type Props = {
  data?: ExerciseResults | null; language: string; retry: () => void;
  divider: string; sessions: boolean;
};

export function ExerciseHistory({ data, language, retry, divider, sessions }: Props) {
  const { t } = useTranslation();
  const { activityName, locale: fallback, labels } = scheduledBrainCopy(language);
  const locale = language.split("-")[0] === "it" ? "it" : fallback;
  const sessionTitle = {en:"Sessions",es:"Sesiones",fr:"Séances",pt:"Sessões",de:"Sitzungen",it:"Sessioni"}[locale];
  const [exercises, setExercises] = useState(!sessions);
  const [title, touch, voice, mixed, level, participated, unscored, pending, previous, more, empty, truncated, error] = copy[locale];
  const [selected, select] = useState<ExerciseMode>();
  const [activity, setActivity] = useState("");
  const [count, setCount] = useState(5);
  const switcher = sessions && <div className="mb-3 flex flex-wrap gap-2">
    {[false,true].map(value => <button key={String(value)} type="button" aria-pressed={exercises === value}
      onClick={() => setExercises(value)} className="min-h-12 flex-auto rounded-full border px-3 font-bold aria-pressed:bg-[#6B21A8] aria-pressed:text-white">
      {value ? title : sessionTitle}
    </button>)}
  </div>;
  if (sessions && !exercises) return <>{switcher}<GameHistory language={language} divider={divider} /></>;
  if (!data) return <>{switcher}<button type="button" className="mb-3 w-full rounded-[22px] border p-4 text-lg" onClick={retry}>{error}</button></>;

  const modes: ExerciseMode[] = ["touch", "voice"];
  if (data.rows.some(row => row.mode === "mixed")) modes.push("mixed");
  const mode = selected && modes.includes(selected) ? selected : data.rows[0]?.mode ?? "touch";
  const rounds = data.rows.filter(row => row.mode === mode);
  const activities = [...new Set(rounds.map(row => row.activity))];
  const filter = activities.includes(activity) ? activity : "";
  const history = filter ? rounds.filter(row => row.activity === filter) : rounds;
  const dates = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const numbers = new Intl.NumberFormat(locale, {maximumFractionDigits: 2});
  const names = {touch, voice, mixed};
  const statuses = { participation: participated, pending, unscored };
  function name(key: string) {
    const game = getBrainCoachActivity(key);
    if (game) return t(game.titleKey, game.title);
    const localized = locale === "it" ? labels.activities : activityName(key);
    return localized === labels.activities ? activityLabel(key, locale).replace(/ · Touch$/, "") : localized;
  }
  return (
    <div className="pb-3" data-testid="exercise-history">
      {switcher || <h3 className="mb-2 text-lg font-bold">{title}</h3>}
      <div role="group" aria-label={title} className="flex flex-wrap gap-1 rounded-[20px] bg-purple-400/10 p-1">
        {modes.map(key => {
          const Icon = key === "voice" ? Mic : key === "touch" ? Hand : Layers;
          return <button key={key} type="button" aria-pressed={mode === key}
            onClick={() => { select(key); setActivity(""); setCount(5); }}
            className="flex min-h-12 flex-auto items-center justify-center gap-1 rounded-[17px] px-2 text-[16px] font-bold aria-pressed:bg-[#6B21A8] aria-pressed:text-white">
            <Icon size={18} aria-hidden="true" />{names[key]}
          </button>;
        })}
      </div>
      {activities.length > 1 && <select aria-label={labels.activities} value={filter}
        className="mt-3 min-h-12 w-full rounded-xl border bg-transparent px-3 text-[16px]"
        onChange={event => { setActivity(event.target.value); setCount(5); }}>
        <option value="">{labels.activities}</option>
        {activities.map(key => <option key={key} value={key}>{name(key)}</option>)}
      </select>}
      <div aria-live="polite">
        {!history.length && <p className="py-4">{empty}</p>}
        <ol className={`divide-y ${divider}`}>
          {history.slice(0,count).map((row, i) => (
            <li key={i} className="py-3 leading-snug">
              <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
                <strong className="text-[18px]">{name(row.activity)}</strong>
                <span className="font-bold tabular-nums">{row.metric === "points"
                  ? numbers.format(row.value!) + " / " + numbers.format(row.possible!)
                  : row.metric === "percent" ? numbers.format(row.value!) + "%" : statuses[row.metric]}</span>
              </div>
              {row.metric === "points" && row.accuracyPct != null && (
                <p className="text-[16px] tabular-nums">
                  {t("memory.accuracy", "Accuracy")} {numbers.format(row.accuracyPct)}%
                </p>
              )}
              <p className="text-[16px] opacity-85">
                {row.level != null && <>{level} {row.level} · </>}
                <time dateTime={row.at}>{dates.format(new Date(row.at))}</time>
              </p>
              {row.previous && <p className="mt-1 text-[16px] font-medium">
                {previous} · {dates.format(new Date(row.previous.at))} · {numbers.format(row.previous.value)}{row.metric === "percent" ? "%" : " / " + row.possible}
              </p>}
              {row.trend && <TrendNote trend={row.trend} locale={locale} />}
            </li>
          ))}
        </ol>
      </div>
      {count < history.length && <button type="button" className="mb-2 min-h-12 w-full rounded-full border font-bold"
        onClick={() => setCount(n => n + 5)}>{more}</button>}
      {data.truncated && <p className="pb-3 text-[16px] opacity-85">{truncated}</p>}
    </div>
  );
}
