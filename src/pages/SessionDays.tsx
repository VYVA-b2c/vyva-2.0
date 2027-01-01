import { useState } from "react";
import { ChevronDown, Hand, Layers, Mic, Puzzle } from "lucide-react";
import { getBrainCoachActivity } from "@/games/brainCoachCatalog";
import type { HistoryPage } from "./GameHistory";

const translations = {
  en: ["Sessions by game", "Sessions", "Other", "Filters", "rounds"],
  es: ["Sesiones por juego", "Sesiones", "Otros", "Filtros", "rondas"],
  de: ["Einheiten pro Spiel", "Einheiten", "Sonstige", "Filter", "Runden"],
  fr: ["Séances par jeu", "Séances", "Autres", "Filtres", "parties"],
  it: ["Sessioni per gioco", "Sessioni", "Altri", "Filtri", "partite"],
  pt: ["Sessões por jogo", "Sessões", "Outros", "Filtros", "rondas"],
};
export function chartCopy(language: string) {
  return (
    translations[language.split("-")[0] as keyof typeof translations] ??
    translations.en
  );
}
const colors = ["#7341ce", "#098c89", "#ed9451", "#3974cc", "#9f91b8"];
type Props = {
  data: Pick<HistoryPage, "sessions" | "total" | "breakdown">;
  language: string;
  label: (game: string) => string;
};
type Round = HistoryPage["sessions"][number];

export function GameChart({
  data,
  language,
  label,
  choose,
  heading,
}: Props & { heading?:string; choose: (key: string) => void }) {
  const [title, sessions, other] = chartCopy(language);
  const [selected, setSelected] = useState<number | null>(null);
  const items = data.breakdown ?? [];
  if (
    !data.total ||
    !items.length ||
    items.reduce((sum, x) => sum + x.count, 0) !== data.total
  )
    return null;
  const slices = items.slice(0, 4).map((x) => ({ ...x, name: label(x.game) }));
  if (items.length > 4)
    slices.push({
      game: "",
      name: other,
      count: items.slice(4).reduce((sum, x) => sum + x.count, 0),
    });
  let offset = 0;
  const number = new Intl.NumberFormat(language);
  return (
    <figure className="mb-4 rounded-[22px] bg-[#f6f2ff] p-4 text-[#2c2046]">
      <figcaption className="mb-3 text-lg font-bold">{heading ?? title}</figcaption>
      <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-3 sm:gap-x-6">
        <div
          className="relative grid aspect-square w-[36%] min-w-[110px] max-w-[174px] place-items-center"
          aria-hidden="true"
        >
          <svg
            viewBox="0 0 120 120"
            className="absolute inset-0 w-full -rotate-90"
          >
            {slices.map(({ game, count }, i) => {
              const start = offset,
                length = (100 * count) / data.total;
              offset += length;
              const gap = slices.length > 1 ? Math.min(0.85, length / 4) : 0;
              return (
                <circle
                  key={game}
                  cx="60"
                  cy="60"
                  r="51"
                  fill="none"
                  stroke={colors[i]}
                  strokeWidth={selected === i ? 17 : 13}
                  pathLength="100"
                  strokeDasharray={`${length - gap} ${100 - length + gap}`}
                  strokeDashoffset={-start}
                  opacity={selected === null || selected === i ? 1 : 0.45}
                />
              );
            })}
          </svg>
          <div className="text-center">
            <strong className="block text-[24px] sm:text-[30px] leading-tight">
              {number.format(data.total)}
            </strong>
            <span className="text-[14px] font-medium">{heading ? "" : sessions}</span>
          </div>
        </div>
        <ul className="min-w-[min(100%,174px)] flex-1">
          {slices.map(({ game, count, name }, i) => {
            const content = (
              <>
                <span
                  className="size-3 shrink-0 rounded-full"
                  style={{ background: colors[i] }}
                />
                <span className="min-w-0 flex-1 text-left [overflow-wrap:anywhere]">
                  {name}
                </span>
                <strong className="tabular-nums">{number.format(count)}</strong>
              </>
            );
            const row =
              "flex min-h-11 w-full items-center gap-2 rounded-xl px-1 font-semibold";
            return (
              <li key={game}>
                {game && slices.length > 1 ? (
                  <button
                    type="button"
                    className={row + " hover:bg-white focus-visible:bg-white"}
                    onFocus={() => setSelected(i)}
                    onBlur={() => setSelected(null)}
                    onMouseEnter={() => setSelected(i)}
                    onMouseLeave={() => setSelected(null)}
                    onClick={() => choose(game)}
                  >
                    {content}
                  </button>
                ) : (
                  <div className={row}>{content}</div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </figure>
  );
}

export function SessionDays({
  data,
  language,
  label,
  divider,
  level,
  incomplete,
  voice,
  mixed,
  touch = "Touch",
  renderRound,
}: Props & {
  divider: string;
  level: string;
  incomplete: string;
  voice: string;
  mixed: string;
  touch?:string;
  renderRound?:(s:Round)=>React.ReactNode;
}) {
  const [, , , , rounds] = chartCopy(language);
  const date = new Intl.DateTimeFormat(language, { dateStyle: "full" });
  const clock = new Intl.DateTimeFormat(language, { timeStyle: "short" });
  const days = new Map<string, Round[][]>();
  for (const item of data.sessions) {
    const key = date.format(new Date(item.played));
    const groups = days.get(key) ?? [];
    const last = groups[groups.length - 1];
    if (
      last &&
      last[0].game === item.game &&
      last[0].mode === item.mode &&
      last[0].finished &&
      item.finished
    )
      last.push(item);
    else groups.push([item]);
    days.set(key, groups);
  }
  function detail(s: Round) {
    if(renderRound) return <div key={s.id}>{renderRound(s)}</div>;
    return (
      <div
        key={s.id}
        className="flex flex-wrap items-baseline justify-between gap-x-2 pt-1 text-[16px]"
      >
        <span className="font-semibold">
          {[
            s.level != null ? level + " " + s.level : null,
            !s.finished ? incomplete : null,
            s.correct != null ? Math.ceil(s.correct) + " / 5" : null,
            s.accuracy != null ? Math.ceil(s.accuracy) + "%" : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
        <time className="tabular-nums opacity-80" dateTime={s.played}>
          {clock.format(new Date(s.played))}
        </time>
      </div>
    );
  }
  return (
    <>
      {Array.from(days, ([day, groups]) => (
        <section key={day} className="mb-4">
          <h3 className="mb-1 rounded-xl bg-purple-400/10 px-3 py-2 text-base font-bold">
            {day}
          </h3>
          <ul className={"divide-y " + divider}>
            {groups.map((group) => {
              const s = group[0];
              const Icon =
                getBrainCoachActivity(s.game)?.icon ??
                (s.mode === "voice" ? Mic : Puzzle);
              const Mode =
                s.mode === "voice" ? Mic : s.mode === "mixed" ? Layers : Hand;
              const tone =
                s.mode === "voice"
                  ? "bg-[#d9f5ef] text-[#09675c]"
                  : s.mode === "mixed"
                    ? "bg-orange-100 text-orange-900"
                    : "bg-[#eee6ff] text-[#5b29a8]";
              const mode =
                s.mode === "voice"
                  ? voice
                  : s.mode === "mixed"
                    ? mixed
                    : touch;
              const title = (
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <strong className="text-[18px] leading-tight">
                    {label(s.game)}
                  </strong>
                  <span
                    className={
                      "inline-flex items-center gap-1 rounded-full px-2 py-1 text-[14px] font-semibold " +
                      tone
                    }
                  >
                    <Mode size={15} aria-hidden="true" />
                    {mode}
                  </span>
                </div>
              );
              return (
                <li key={s.id} className="flex gap-3 px-1 py-4">
                  <span className="mt-1 grid size-10 shrink-0 place-items-center rounded-2xl bg-purple-400/10">
                    <Icon size={23} aria-hidden="true" />
                  </span>
                  {group.length === 1 ? (
                    <div className="min-w-0 flex-1">
                      {title}
                      {detail(s)}
                    </div>
                  ) : (
                    <details className="min-w-0 flex-1 [&[open]_.round-chevron]:rotate-180">
                      <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                        {title}
                        <span className="mt-1 flex flex-wrap items-center gap-1 font-semibold">
                          {group.length} {rounds}{" "}
                          <ChevronDown
                            className="round-chevron"
                            size={18}
                            aria-hidden="true"
                          />
                          <span className="ml-auto font-normal tabular-nums opacity-80">
                            {clock.format(new Date(s.played))}
                          </span>
                        </span>
                      </summary>
                      <div className="mt-2 border-l-2 border-purple-300 pl-3">
                        {group.map(detail)}
                      </div>
                    </details>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </>
  );
}
