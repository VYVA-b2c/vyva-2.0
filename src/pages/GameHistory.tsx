import { SlidersHorizontal, X } from "lucide-react";
import { GameChart, SessionDays, chartCopy } from "./SessionDays";
import { useState, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/contexts/AuthContext";
import { apiFetch } from "@/lib/queryClient";
import { activityLabel } from "@/lib/brainCoachReport";
import { getBrainCoachActivity } from "@/games/brainCoachCatalog";

const copy = {
  en: [
    "Full history",
    "Game",
    "Level",
    "From",
    "To",
    "All",
    "Clear filters",
    "No games match these filters.",
    "Previous",
    "Next",
    "Loading history…",
    "Try again",
    "Couldn’t load your history.",
    "Choose an end date on or after the start date.",
    "Incomplete",
    "Voice practice",
    "Voice",
    "Mode",
    "of",
  ],
  es: [
    "Historial completo",
    "Juego",
    "Nivel",
    "Desde",
    "Hasta",
    "Todos",
    "Borrar filtros",
    "No hay juegos con estos filtros.",
    "Anterior",
    "Siguiente",
    "Cargando historial…",
    "Reintentar",
    "No se pudo cargar el historial.",
    "La fecha final no puede ser anterior a la inicial.",
    "Sin terminar",
    "Práctica por voz",
    "Voz",
    "Modo",
    "de",
  ],
  fr: [
    "Historique complet",
    "Jeu",
    "Niveau",
    "Du",
    "Au",
    "Tous",
    "Effacer les filtres",
    "Aucun jeu ne correspond à ces filtres.",
    "Précédent",
    "Suivant",
    "Chargement…",
    "Réessayer",
    "Impossible de charger l’historique.",
    "La date de fin doit être égale ou postérieure à la date de début.",
    "Inachevé",
    "Exercice vocal",
    "Voix",
    "Mode",
    "sur",
  ],
  de: [
    "Gesamter Verlauf",
    "Spiel",
    "Stufe",
    "Von",
    "Bis",
    "Alle",
    "Filter löschen",
    "Keine Spiele für diese Filter.",
    "Zurück",
    "Weiter",
    "Verlauf wird geladen…",
    "Erneut versuchen",
    "Verlauf konnte nicht geladen werden.",
    "Das Enddatum darf nicht vor dem Startdatum liegen.",
    "Unvollständig",
    "Sprachübung",
    "Sprache",
    "Modus",
    "von",
  ],
  pt: [
    "Histórico completo",
    "Jogo",
    "Nível",
    "De",
    "Até",
    "Todos",
    "Limpar filtros",
    "Nenhum jogo corresponde a estes filtros.",
    "Anterior",
    "Seguinte",
    "A carregar…",
    "Tentar novamente",
    "Não foi possível carregar o histórico.",
    "A data final não pode ser anterior à inicial.",
    "Incompleto",
    "Prática por voz",
    "Voz",
    "Modo",
    "de",
  ],
  it: [
    "Cronologia completa",
    "Gioco",
    "Livello",
    "Dal",
    "Al",
    "Tutti",
    "Cancella filtri",
    "Nessun gioco corrisponde ai filtri.",
    "Indietro",
    "Avanti",
    "Caricamento…",
    "Riprova",
    "Impossibile caricare la cronologia.",
    "La data finale non può precedere quella iniziale.",
    "Incompleto",
    "Esercizio vocale",
    "Voce",
    "Modalità",
    "di",
  ],
};
export function mixedLabel(language: string) {
  const labels: Record<string, string> = {
    es: "Mixto",
    fr: "Mixte",
    de: "Gemischt",
    pt: "Misto",
    it: "Misto",
  };
  return labels[language.split("-")[0]] ?? "Mixed";
}
export function historyCopy(language: string) {
  return copy[language.split("-")[0] as keyof typeof copy] ?? copy.en;
}
export type HistoryPage = {
  breakdown?: { game: string; count: number }[];
  games: string[];
  levels: number[];
  size: number;
  total: number;
  sessions: {
    id: string;
    game: string;
    mode: "touch" | "voice" | "mixed";
    level: number | null;
    played: string;
    finished: boolean;
    correct: number | null;
    accuracy: number | null;
  }[];
};
const reset = { game: "", level: "", from: "", to: "", mode: "" };
const control =
  "block mt-1 min-h-12 w-full min-w-0 max-w-full rounded-xl border border-[#CAB3DF] bg-white px-2 text-base font-medium text-[#281740] focus-visible:ring-2";
const action =
  "min-h-12 rounded-full border border-[#CAB3DF] px-4 font-bold disabled:opacity-45 focus-visible:ring-2";
function midnight(date: string, next = false) {
  const d = new Date(date + "T00:00:00");
  if (next) d.setDate(d.getDate() + 1);
  return d.toISOString();
}
export function GameHistory({
  language,
  divider,
}: {
  language: string;
  divider: string;
}) {
  const { user } = useAuth();
  const { t } = useTranslation();
  const [
    ,
    game,
    level,
    from,
    to,
    all,
    clear,
    empty,
    prev,
    next,
    loading,
    retry,
    error,
    invalid,
    incomplete,
    voicePractice,
    voice,
    mode,
    of,
  ] = historyCopy(language);
  const mixed = mixedLabel(language);
  const [filters, setFilters] = useState(reset);
  const [page, setPage] = useState(1);
  const results = useRef<HTMLDivElement>(null);
  const invalidRange = Boolean(
    filters.from && filters.to && filters.from > filters.to,
  );
  const params = new URLSearchParams({ page: String(page) });
  for (const key of ["game", "level", "mode"] as const)
    if (filters[key]) params.set(key, filters[key]);
  if (filters.from) params.set("from", midnight(filters.from));
  if (filters.to) params.set("until", midnight(filters.to, true));
  const url = "/api/games/activity-history?" + params;
  const { data, isError, refetch, isPlaceholderData } = useQuery<HistoryPage>({
    queryKey: ["/api/games/activity-history", user?.id, url],
    enabled: Boolean(user?.id) && !invalidRange,
    gcTime: 0,
    placeholderData: (previous, query) =>
      query?.queryKey[1] === user?.id ? previous : undefined,
    retry: false,
    queryFn: async ({ signal }) => {
      const response = await apiFetch(url, { signal, cache: "no-store" });
      if (!response.ok) throw Error("history");
      return response.json();
    },
  });
  function label(key: string) {
    if (key === "voice_practice") return voicePractice;
    const g = getBrainCoachActivity(key);
    return g
      ? t(g.titleKey, g.title)
      : activityLabel(key, language).replace(/ · Touch$/, "");
  }
  function update(key: keyof typeof reset, value: string) {
    setFilters({ ...filters, [key]: value });
    setPage(1);
  }
  function select(
    key: "game" | "mode" | "level",
    name: string,
    options: [string, string][],
  ) {
    if (filters[key] && !options.some(([k]) => k === filters[key]))
      options.push([
        filters[key],
        key === "game" ? label(filters[key]) : filters[key],
      ]);
    return (
      <label className="min-w-0">
        {name}
        <select
          className={control}
          value={filters[key]}
          onChange={(e) => update(key, e.target.value)}
        >
          <option value="">{all}</option>
          {options.map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
    );
  }
  function change(n: number) {
    setPage(n);
    results.current?.focus();
    results.current?.scrollIntoView?.({ block: "start" });
  }
  const [expanded, setExpanded] = useState(false);
  const filterCount = Object.values(filters).filter(Boolean).length;
  const start = (page - 1) * (data?.size ?? 0);
  return (
    <div className="pb-4 text-base [overflow-wrap:anywhere]">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          aria-expanded={expanded}
          className={action + " inline-flex items-center gap-2"}
          onClick={() => setExpanded(!expanded)}
        >
          <SlidersHorizontal size={18} aria-hidden="true" />
          {chartCopy(language)[3]}
          {filterCount ? " (" + filterCount + ")" : ""}
        </button>
        {data && !invalidRange && !isError && !isPlaceholderData && data.sessions.length > 0 && (
          <span role="status" className="font-medium tabular-nums opacity-80">
            {start + 1}–{start + data.sessions.length} {of} {data.total}
          </span>
        )}
        {filters.game && !expanded && (
          <button
            type="button"
            className="flex min-h-11 items-center gap-2 rounded-full bg-purple-400/10 px-3 font-semibold"
            onClick={() => update("game", "")}
            aria-label={clear + " · " + label(filters.game)}
          >
            {label(filters.game)}
            <X size={17} aria-hidden="true" />
          </button>
        )}
        {filterCount > 0 && (
          <button
            type="button"
            className="min-h-11 font-bold underline"
            onClick={() => {
              setFilters(reset);
              setPage(1);
            }}
          >
            {clear}
          </button>
        )}
      </div>
      {expanded && (
        <div className="mb-4 grid grid-cols-2 gap-3 font-semibold [@media(max-width:390px)]:grid-cols-1">
          <div className="col-span-full min-w-0">
            {select(
              "game",
              game,
              (data?.games ?? [])
                .map((k) => [k, label(k)] as [string, string])
                .sort((a, b) => a[1].localeCompare(b[1], language)),
            )}
          </div>
          {select(
            "level",
            level,
            (data?.levels ?? []).map((n) => [String(n), String(n)]),
          )}
          {select("mode", mode, [
            ["touch", "Touch"],
            ["voice", voice],
            ["mixed", mixed],
          ])}
          {(["from", "to"] as const).map((key) => (
            <label key={key} className="min-w-0">
              {key === "from" ? from : to}
              <input
                type="date"
                className={control}
                value={filters[key]}
                onChange={(e) => update(key, e.target.value)}
              />
            </label>
          ))}
        </div>
      )}
      <div ref={results} tabIndex={-1} className="scroll-mt-24">
        {invalidRange ? (
          <p role="alert">{invalid}</p>
        ) : isError ? (
          <div role="alert">
            {error}{" "}
            <button
              type="button"
              className={action}
              onClick={() => void refetch()}
            >
              {retry}
            </button>
          </div>
        ) : !data || isPlaceholderData ? (
          <p role="status">{loading}</p>
        ) : (
          <>
            <GameChart
              data={data}
              language={language}
              label={label}
              choose={(key) => {
                update("game", key);
                setExpanded(false);
              }}
            />
            {data.total === 0 && <p role="status">{empty}</p>}
            <SessionDays
              data={data}
              language={language}
              label={label}
              divider={divider}
              level={level}
              voice={voice}
              mixed={mixed}
              incomplete={incomplete}
            />
            {data.total > data.size && (
              <div className="flex flex-wrap justify-between gap-2">
                <button
                  type="button"
                  disabled={page === 1}
                  className={action}
                  onClick={() => change(page - 1)}
                >
                  {prev}
                </button>
                <button
                  type="button"
                  disabled={start + data.sessions.length >= data.total}
                  className={action}
                  onClick={() => change(page + 1)}
                >
                  {next}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
