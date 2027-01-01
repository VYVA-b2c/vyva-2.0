import { TrendNote } from "./TrendNote";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { GameChart, SessionDays, chartCopy } from "./SessionDays";
import { Mic, Hand, Layers, SlidersHorizontal } from "lucide-react";
import { GameHistory, historyCopy } from "./GameHistory";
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
  const [title, touch, voice, mixed, level, participated, unscored, pending, previous, more, , truncated, error] = copy[locale];
  const [,gameLabel,,fromLabel,toLabel,all,clear,empty,,,,,,invalid,incomplete,voicePractice] = historyCopy(language);
  const initial = { mode:"", activity:"", level:"", from:"", to:"" };
  const [filters, setFilters] = useState(initial);
  const [expanded, setExpanded] = useState(false);
  const [archive, setArchive] = useState(false);
  const [count, setCount] = useState(10);
  function update(patch: Partial<typeof initial>) {
    setFilters(current => ({...current, ...patch}));
    setCount(10);
  }
  if (!data) return <>
    <button type="button" className="mb-3 w-full rounded-[22px] border p-4 text-lg" onClick={retry}>{error}</button>
    {sessions && <GameHistory language={language} divider={divider} />}
  </>;
  const modes: ExerciseMode[] = ["touch", "voice"];
  if (data.rows.some(row => row.mode === "mixed")) modes.push("mixed");
  const rounds = data.rows.filter(row => !filters.mode || row.mode === filters.mode);
  const activities = [...new Set(rounds.map(row => row.activity))];
  const selected = rounds.filter(row => !filters.activity || row.activity === filters.activity);
  const levels = [...new Set(selected.flatMap(row => row.level == null ? [] : [row.level]))].sort((a,b) => a-b);
  const invalidRange = filters.from && filters.to && filters.from > filters.to;
  const start = filters.from ? new Date(filters.from+"T00:00:00").getTime() : -Infinity;
  const end = new Date(filters.to+"T00:00:00");
  end.setDate(end.getDate()+1);
  const history = invalidRange ? [] : selected.filter(row =>
    (!filters.level || String(row.level) === filters.level) &&
    Date.parse(row.at) >= start && (!filters.to || Date.parse(row.at) < end.getTime()));
  const games = new Map<string,number>();
  for (const row of history) games.set(row.activity,(games.get(row.activity) ?? 0)+1);
  const chart = {
    total:history.length,
    breakdown:Array.from(games,([game,count])=>({game,count})).sort((a,b)=>b.count-a.count),
    sessions:history.slice(0,count).map((row,i)=>({
      id:String(i),game:row.activity,mode:row.mode,level:row.level,played:row.at,
      finished:!row.incomplete,correct:null,accuracy:null,
    })),
  };
  const filterCount=[filters.activity,filters.level,filters.from,filters.to].filter(Boolean).length;
  const control = "mt-1 block min-h-12 w-full min-w-0 max-w-full rounded-xl border border-[#CAB3DF] bg-transparent px-2 text-base font-medium";
  const clock = new Intl.DateTimeFormat(locale,{timeStyle:"short"});
  const dates = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const numbers = new Intl.NumberFormat(locale, {maximumFractionDigits: 0});
  const whole = (value: number) => numbers.format(Math.ceil(value));
  const names = {touch, voice, mixed};
  const statuses = { participation: participated, pending, unscored };
  function name(key: string) {
    if (key === "voice_practice") return voicePractice;
    const game = getBrainCoachActivity(key);
    if (game) return t(game.titleKey, game.title);
    const localized = locale === "it" ? labels.activities : activityName(key);
    return localized === labels.activities ? activityLabel(key, locale).replace(/ · Touch$/, "") : localized;
  }
  return (
    <div className="pb-3" data-testid="exercise-history">

      <div role="group" aria-label={title} className="flex flex-wrap gap-1 rounded-[20px] bg-purple-400/10 p-1">
        <button type="button" aria-pressed={!filters.mode} onClick={() => update({mode:"",activity:"",level:""})}
          className="min-h-12 flex-auto rounded-[17px] px-3 font-bold aria-pressed:bg-[#6B21A8] aria-pressed:text-white">{all}</button>
        {modes.map(key => {
          const Icon = key === "voice" ? Mic : key === "touch" ? Hand : Layers;
          return <button key={key} type="button" aria-pressed={filters.mode === key}
            onClick={() => update({mode:key,activity:"",level:""})}
            className="flex min-h-12 flex-auto items-center justify-center gap-1 rounded-[17px] px-2 text-[16px] font-bold aria-pressed:bg-[#6B21A8] aria-pressed:text-white">
            <Icon size={18} aria-hidden="true" />{names[key]}
          </button>;
        })}
      </div>
      <div className="my-3 flex flex-wrap items-center justify-between gap-2">
        <button type="button" className="inline-flex min-h-12 items-center gap-2 rounded-full border border-[#CAB3DF] px-4 font-bold"
          aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
          <SlidersHorizontal size={18} aria-hidden="true"/>{chartCopy(language)[3]}{filterCount ? " ("+filterCount+")" : ""}
        </button>
        {filters.activity && !expanded && <span className="font-semibold">{name(filters.activity)}</span>}
        {(filterCount>0 || filters.mode) && <button type="button" className="min-h-12 font-bold underline" onClick={()=>update(initial)}>{clear}</button>}
      </div>
      {expanded && <div className="my-3 grid grid-cols-2 gap-3 text-base font-semibold [@media(max-width:390px)]:grid-cols-1">
        <label className="min-w-0">{gameLabel}
          <select className={control} value={filters.activity} onChange={e => update({activity:e.target.value,level:""})}>
            <option value="">{all}</option>
            {activities.map(key => <option key={key} value={key}>{name(key)}</option>)}
          </select>
        </label>
        <label className="min-w-0">{level}
          <select className={control} value={filters.level} onChange={e => update({level:e.target.value})}>
            <option value="">{all}</option>
            {levels.map(n => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <label className="min-w-0">{fromLabel}
          <input className={control} type="date" value={filters.from} onChange={e => update({from:e.target.value})}/>
        </label>
        <label className="min-w-0">{toLabel}
          <input className={control} type="date" value={filters.to} onChange={e => update({to:e.target.value})}/>
        </label>
      </div>}
      <span role="status" className="sr-only">{title} · {numbers.format(history.length)}</span>
      <GameChart data={chart} language={language} label={name} heading={data.truncated ? title+" · "+truncated : title}
        choose={activity=>{update({activity});setExpanded(false);}} />
      <div>
        {invalidRange ? <p role="alert">{invalid}</p> : !history.length && <p className="py-4">{empty}</p>}
        <SessionDays key={JSON.stringify(filters)} data={chart} language={language} label={name}
          level={level} voice={voice} mixed={mixed} touch={touch} divider={divider} incomplete={incomplete}
          renderRound={item=>{
            const row = history[Number(item.id)];
            return <div className="py-2 leading-snug">
              <div className="flex flex-wrap items-baseline justify-between gap-1">
                {row.level != null && <span>{level} {row.level}</span>}
                <span className="text-xl font-bold tabular-nums">{row.incomplete ? incomplete : row.metric === "points"
                  ? whole(row.value!) + " / " + whole(row.possible!)
                  : row.metric === "percent" ? whole(row.value!) + "%" : statuses[row.metric]}</span>
              </div>
              {row.metric === "points" && row.accuracyPct != null && (
                <p className="text-[16px] tabular-nums">
                  {t("memory.accuracy", "Accuracy")} {whole(row.accuracyPct)}%
                </p>
              )}
              <p className="text-[16px] opacity-85">
                <time dateTime={row.at}>{clock.format(new Date(row.at))}</time>
              </p>
              {row.previous && <p className="mt-3 border-t border-purple-400/20 pt-2 text-[16px] font-medium">
                {previous} · {dates.format(new Date(row.previous.at))} · {whole(row.previous.value)}{row.metric === "percent" ? "%" : " / " + whole(row.possible!)}
              </p>}
              {row.trend && <TrendNote trend={row.trend} locale={locale} />}
            </div>;
          }} />
      </div>
      {count < history.length && <button type="button" className="my-3 min-h-12 w-full rounded-full border font-bold"
        onClick={() => setCount(n => n + 10)}>{more}</button>}
      {data.truncated && <details className="mt-3" onToggle={e => setArchive(e.currentTarget.open)}>
        <summary className="cursor-pointer py-3 font-semibold">{truncated} · {sessionTitle}</summary>
        {archive && <GameHistory language={language} divider={divider} />}
      </details>}
    </div>
  );
}
