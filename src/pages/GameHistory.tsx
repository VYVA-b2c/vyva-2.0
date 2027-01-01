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
  const labels: Record<string,string> = { es:"Mixto", fr:"Mixte", de:"Gemischt", pt:"Misto", it:"Misto" };
  return labels[language.split("-")[0]] ?? "Mixed";
}
export function historyCopy(language: string) {
  return copy[language.split("-")[0] as keyof typeof copy] ?? copy.en;
}
type HistoryPage = {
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
  const start = (page - 1) * (data?.size ?? 0);
  return (
    <div className="pb-4 text-base">
      <div className="grid grid-cols-2 gap-3 font-semibold [@media(max-width:390px)]:grid-cols-1">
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
      <button
        type="button"
        className="min-h-12 font-bold underline"
        onClick={() => {
          setFilters(reset);
          setPage(1);
        }}
      >
        {clear}
      </button>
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
            <p className="font-semibold" role="status">
              {data.total
                ? start +
                  1 +
                  "–" +
                  (start + data.sessions.length) +
                  " " +
                  of +
                  " " +
                  data.total
                : empty}
            </p>
            <ul className={"divide-y " + divider}>
              {data.sessions.map((s) => (
                <li key={s.id} className="py-3">
                  <p className="text-[18px] font-bold leading-tight">
                    {label(s.game)} · {s.mode === "voice" ? voice : s.mode === "mixed" ? mixed : "Touch"}
                  </p>
                  <p className="mt-1 font-semibold">
                    {[
                      s.level != null ? level + " " + s.level : null,
                      !s.finished ? incomplete : null,
                      s.correct != null ? Math.ceil(s.correct) + " / 5" : null,
                      s.accuracy != null ? Math.ceil(s.accuracy) + "%" : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  <time className="font-medium opacity-85" dateTime={s.played}>
                    {new Date(s.played).toLocaleString(language, {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}
                  </time>
                </li>
              ))}
            </ul>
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
