import { recallCopy } from "./WordRecallStatus";
import type { createVisualJournal } from "./wordRecallJournal";
import { pairsByStage } from "./visualProgress";
import type { LanguageCode } from "@/i18n/languages";
type State = ReturnType<ReturnType<typeof createVisualJournal>["snapshot"]>;
const labels = {
  es: [
    "Nivel",
    "Racha",
    "Faltan",
    "Falta",
    "Máximo",
    "fallos",
    "fallo",
    "Pasar a {n} parejas",
    "¡Nivel superado!",
    "¡Reto completado!",
    "Termina a tu ritmo.",
    "¡Una más!",
    "¡Buen comienzo!",
    "Tres rondas seguidas con un máximo de {n} fallos en cada una.",
  ],
  en: [
    "Level",
    "Streak",
    "To go",
    "To go",
    "Limit",
    "misses",
    "miss",
    "Move to {n} pairs",
    "Level complete!",
    "Challenge complete!",
    "Finish at your own pace.",
    "One more!",
    "Great start!",
    "Finish three rounds in a row with at most {n} misses each.",
  ],
  fr: [
    "Niveau",
    "Série",
    "Reste",
    "Reste",
    "Maximum",
    "erreurs",
    "erreur",
    "Passer à {n} paires",
    "Niveau réussi !",
    "Défi réussi !",
    "À votre rythme.",
    "Encore une !",
    "Bon début !",
    "Terminez trois manches de suite avec au plus {n} erreurs par manche.",
  ],
  de: [
    "Stufe",
    "Serie",
    "Noch",
    "Noch",
    "Maximal",
    "Fehler",
    "Fehler",
    "Weiter mit {n} Paaren",
    "Stufe geschafft!",
    "Ziel erreicht!",
    "In deinem Tempo.",
    "Noch eine!",
    "Guter Start!",
    "Schaffe drei Runden in Folge mit höchstens {n} Fehlern pro Runde.",
  ],
  it: [
    "Livello",
    "Serie",
    "Mancano",
    "Manca",
    "Massimo",
    "errori",
    "errore",
    "Passa a {n} coppie",
    "Livello superato!",
    "Sfida completata!",
    "Fai con calma.",
    "Ancora una!",
    "Ottimo inizio!",
    "Completa tre round di fila con al massimo {n} errori ciascuno.",
  ],
  pt: [
    "Nível",
    "Série",
    "Faltam",
    "Falta",
    "Máximo",
    "erros",
    "erro",
    "Passar a {n} pares",
    "Nível concluído!",
    "Desafio concluído!",
    "Ao seu ritmo.",
    "Só mais uma!",
    "Bom começo!",
    "Termine três rondas seguidas com no máximo {n} erros em cada uma.",
  ],
};
export function visualCopy(
  language: LanguageCode,
  stage: number,
  misses: number,
  state?: State,
) {
  const t = labels[language] ?? labels.en;
  const { txt } = recallCopy(language, 3);
  const q = state?.counts[stage] ?? 0;
  const limit = pairsByStage[stage] - 1;
  const next = (state?.unlocked ?? stage) > stage;
  return {
    txt,
    q,
    stageLabel: t[0] + " " + stage,
    streak: t[1] + " " + q + "/3",
    remaining:
      q === 3 ? t[stage === 5 ? 9 : 8] : t === labels.en ? (3-q) + " to go" : t[q === 2 ? 3 : 2] + " " + (3 - q),
    score: misses + " " + t[misses === 1 ? 6 : 5],
    limit: t[4] + " " + limit,
    rule: t[13].replace("{n}", String(limit)),
    feedback:
      q === 3
        ? t[stage === 5 ? 9 : 8]
        : q === 0
          ? txt("reset")
          : q === 1
            ? t[12]
            : t[11],
    action: next
      ? t[7].replace("{n}", String(pairsByStage[state!.unlocked]))
      : txt("keepGoing"),
    practice: t[10],
  };
}
export function VisualStatus({
  language,
  stage,
  misses,
  state,
  result = false,
  retry,
}: {
  language: LanguageCode;
  stage: number;
  misses: number;
  state?: State;
  result?: boolean;
  retry: () => void;
}) {
  const c = visualCopy(language, stage, misses, state);
  return (
    <span
      className="block text-base leading-snug font-semibold"
      role="status"
      aria-live="polite"
    >
      <span className="flex flex-wrap justify-between gap-1">
        <strong>{result ? c.streak : c.stageLabel}</strong>
        <span>{result ? c.limit : c.streak}</span>
      </span>
      <span
        role="progressbar"
        aria-label={c.stageLabel}
        aria-valuetext={c.streak}
        aria-valuemin={0}
        aria-valuemax={3}
        aria-valuenow={c.q}
        className="my-2 flex gap-1"
      >
        {[1, 2, 3].map((i) => (
          <span
            key={i}
            className={
              "h-2 flex-1 rounded-full " +
              (i <= c.q ? "bg-[#6B21A8]" : "bg-[#E6DCEF]")
            }
          />
        ))}
      </span>
      {result ? (
        state &&
        !state.failed && (
          <strong className="block">
            {c.feedback}
            {c.q === 1 ? " · " + c.remaining : ""}
          </strong>
        )
      ) : (
        <span className="flex flex-wrap justify-between gap-1">
          <span>
            {c.score} · {c.limit}
          </span>
          <span>
            {misses >= pairsByStage[stage] ? c.practice : c.remaining}
          </span>
        </span>
      )}
      <span className="block">
        {!state ? (
          c.txt("signIn")
        ) : state.failed ? (
          c.txt("failed")
        ) : state.pending ? (
          c.txt("pending")
        ) : state.offline ? (
          c.txt("offline")
        ) : result ? (
          <span className="sr-only">{c.txt("saved")}</span>
        ) : null}
      </span>
      {state && (state.pending > 0 || state.failed > 0 || state.offline) && (
        <button type="button" className="min-h-12 underline" onClick={retry}>
          {c.txt("retry")}
        </button>
      )}
    </span>
  );
}
