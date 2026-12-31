import { recallPolicy, correctCount, sizeOf } from "./wordRecallProgress";
import type { createRecallJournal } from "./wordRecallJournal";

const messages = {
  en: {
    stage: "Level {l}",
    progress: "Perfect streak · {q} of 3",
    two: "{left} more perfect rounds to level up",
    one: "1 more perfect round to level up",
    unlock: "{m} words unlocked!",
    finalLeft: "Final level · {left} perfect rounds left",
    mastered: "Final level completed!",
    keepGoing: "Play again",
    advance: "Move to {m} words",
    practise: "Practise with {n} words",
    start: "A good start!",
    rhythm: "You’re finding your rhythm!",
    good: "Nice work!",
    slow: "Take your time.",
    retryRound: "Try again when ready.",
    pending: "Saved on this device. Sync pending.",
    failed: "Not saved. Retry before leaving.",
    retry: "Retry save",
    saved: "Saved",
    offline: "History unavailable. Showing device progress.",
    stats:
      "Last 5 saved rounds at this level · {hits} of {total} words recalled.",
    signIn: "Sign in to save progress.",
    finalOne: "One more perfect round to finish!",
    practice: "Practice round",
    three: "{left} perfect rounds to level up",
    leftTwo: "2 more to level up",
    leftOne: "1 more to level up",
    reset: "Streak reset. Level kept.",
    streak: "Perfect streak · {q}/3",
  },
  es: {
    stage: "Nivel {l}",
    progress: "Racha perfecta · {q} de 3",
    two: "{left} rondas perfectas para subir de nivel",
    one: "1 ronda perfecta para subir de nivel",
    unlock: "¡Ya puedes jugar con {m} palabras!",
    finalLeft: "Último nivel · Faltan {left} rondas perfectas",
    mastered: "¡Has completado el último nivel!",
    keepGoing: "Volver a jugar",
    advance: "Pasar a {m} palabras",
    practise: "Practicar con {n} palabras",
    start: "¡Buen comienzo!",
    rhythm: "¡Vas a buen ritmo!",
    good: "¡Bien hecho!",
    slow: "Sin prisa.",
    retryRound: "A tu ritmo.",
    pending: "Guardado en este dispositivo. Sincronización pendiente.",
    failed: "No se ha guardado. Vuelve a intentarlo antes de salir.",
    retry: "Reintentar guardado",
    saved: "Guardado",
    offline: "Historial no disponible. Mostramos el progreso del dispositivo.",
    stats:
      "Últimas 5 rondas guardadas en este nivel · Recordaste {hits} de {total} palabras.",
    signIn: "Inicia sesión para guardar tu progreso.",
    finalOne: "¡Una ronda perfecta más para terminar!",
    practice: "Ronda de práctica",
    three: "{left} rondas perfectas para subir de nivel",
    leftTwo: "Faltan 2 para subir de nivel",
    leftOne: "Falta 1 para subir de nivel",
    reset: "Racha a cero. Conservas tu nivel.",
    streak: "Racha perfecta · {q}/3",
  },
  fr: {
    stage: "Niveau {l}",
    progress: "Série parfaite · {q} sur 3",
    two: "{left} manches parfaites pour monter de niveau",
    one: "1 manche parfaite pour monter de niveau",
    unlock: "Vous pouvez passer à {m} mots !",
    finalLeft: "Dernier niveau · Encore {left} manches parfaites",
    mastered: "Dernier niveau terminé !",
    keepGoing: "Rejouer",
    advance: "Passer à {m} mots",
    practise: "S’entraîner avec {n} mots",
    start: "Bon début !",
    rhythm: "Vous trouvez votre rythme !",
    good: "Bravo !",
    slow: "Prenez votre temps.",
    retryRound: "À votre rythme.",
    pending: "Enregistré sur cet appareil. Synchronisation en attente.",
    failed: "Non enregistré. Réessayez avant de quitter.",
    retry: "Réessayer l’enregistrement",
    saved: "Enregistré",
    offline: "Historique indisponible. Progression locale affichée.",
    stats:
      "5 dernières manches enregistrées à ce niveau · {hits} mots retenus sur {total}.",
    signIn: "Connectez-vous pour enregistrer vos progrès.",
    finalOne: "Encore une manche parfaite pour finir !",
    practice: "Manche d’entraînement",
    three: "{left} manches parfaites pour monter de niveau",
    leftTwo: "Encore 2 pour monter de niveau",
    leftOne: "Encore 1 pour monter de niveau",
    reset: "Série à zéro. Niveau conservé.",
    streak: "Série parfaite · {q}/3",
  },
  de: {
    stage: "Stufe {l}",
    progress: "Fehlerfreie Runden in Folge · {q} von 3",
    two: "Noch {left} perfekte Runden bis zur nächsten Stufe",
    one: "Noch 1 perfekte Runde bis zur nächsten Stufe",
    unlock: "{m} Wörter sind freigeschaltet!",
    finalLeft: "Letzte Stufe · Noch {left} fehlerfreie Runden",
    mastered: "Letzte Stufe geschafft!",
    keepGoing: "Nochmal spielen",
    advance: "Zu {m} Wörtern wechseln",
    practise: "Mit {n} Wörtern üben",
    start: "Guter Start!",
    rhythm: "Sie kommen in Schwung!",
    good: "Gut gemacht!",
    slow: "Ganz in Ruhe.",
    retryRound: "In Ihrem Tempo.",
    pending: "Auf diesem Gerät gespeichert. Abgleich steht aus.",
    failed: "Nicht gespeichert. Bitte vor dem Verlassen erneut versuchen.",
    retry: "Speichern erneut versuchen",
    saved: "Gespeichert",
    offline: "Verlauf nicht verfügbar. Lokaler Stand wird angezeigt.",
    stats:
      "Letzte 5 gespeicherte Runden dieser Stufe · {hits} von {total} Wörtern erkannt.",
    signIn: "Zum Speichern bitte anmelden.",
    finalOne: "Noch eine fehlerfreie Runde zum Abschluss!",
    practice: "Übungsrunde",
    three: "Noch {left} perfekte Runden bis zur nächsten Stufe",
    leftTwo: "Noch 2 bis zur nächsten Stufe",
    leftOne: "Noch 1 bis zur nächsten Stufe",
    reset: "Serie zurückgesetzt. Stufe bleibt.",
    streak: "Fehlerfrei in Folge · {q}/3",
  },
  it: {
    stage: "Livello {l}",
    progress: "Serie perfetta · {q} su 3",
    two: "{left} turni perfetti per salire di livello",
    one: "1 turno perfetto per salire di livello",
    unlock: "Puoi passare a {m} parole!",
    finalLeft: "Ultimo livello · Mancano {left} turni perfetti",
    mastered: "Ultimo livello completato!",
    keepGoing: "Gioca ancora",
    advance: "Passa a {m} parole",
    practise: "Esercitati con {n} parole",
    start: "Buon inizio!",
    rhythm: "Hai trovato il ritmo!",
    good: "Ottimo lavoro!",
    slow: "Con calma.",
    retryRound: "Segui il tuo ritmo.",
    pending: "Salvato su questo dispositivo. Sincronizzazione in attesa.",
    failed: "Non salvato. Riprova prima di uscire.",
    retry: "Riprova a salvare",
    saved: "Salvato",
    offline: "Cronologia non disponibile. Progressi locali visualizzati.",
    stats:
      "Ultimi 5 turni salvati a questo livello · {hits} parole ricordate su {total}.",
    signIn: "Accedi per salvare i progressi.",
    finalOne: "Un altro turno perfetto per finire!",
    practice: "Turno di pratica",
    three: "{left} turni perfetti per salire di livello",
    leftTwo: "Ne mancano 2 per salire",
    leftOne: "Ne manca 1 per salire",
    reset: "Serie azzerata. Livello mantenuto.",
    streak: "Serie perfetta · {q}/3",
  },
  pt: {
    stage: "Nível {l}",
    progress: "Série perfeita · {q} de 3",
    two: "{left} rondas perfeitas para subir de nível",
    one: "1 ronda perfeita para subir de nível",
    unlock: "Já pode jogar com {m} palavras!",
    finalLeft: "Último nível · Faltam {left} rondas perfeitas",
    mastered: "Último nível concluído!",
    keepGoing: "Jogar novamente",
    advance: "Passar a {m} palavras",
    practise: "Praticar com {n} palavras",
    start: "Bom começo!",
    rhythm: "Está a ganhar ritmo!",
    good: "Muito bem!",
    slow: "Sem pressa.",
    retryRound: "Ao seu ritmo.",
    pending: "Guardado neste dispositivo. Sincronização pendente.",
    failed: "Não foi guardado. Tente novamente antes de sair.",
    retry: "Voltar a guardar",
    saved: "Guardado",
    offline: "Histórico indisponível. A mostrar o progresso local.",
    stats:
      "Últimas 5 rondas guardadas neste nível · Recordou {hits} de {total} palavras.",
    signIn: "Inicie sessão para guardar o progresso.",
    finalOne: "Só mais uma ronda perfeita para terminar!",
    practice: "Ronda de prática",
    three: "{left} rondas perfeitas para subir de nível",
    leftTwo: "Faltam 2 para subir de nível",
    leftOne: "Falta 1 para subir de nível",
    reset: "Série a zero. Mantém o nível.",
    streak: "Série perfeita · {q}/3",
  },
} as const;
const sequenceCopy = {
  en: ["{m} steps unlocked!", "Move to {m} steps", "Reverse practice"],
  es: ["¡{m} pasos desbloqueados!", "Pasar a {m} pasos", "Practicar al revés"],
  fr: [
    "{m} étapes débloquées !",
    "Passer à {m} étapes",
    "S’entraîner à l’envers",
  ],
  de: [
    "{m} Schritte freigeschaltet!",
    "Weiter mit {m} Schritten",
    "Rückwärts üben",
  ],
  it: ["{m} passi sbloccati!", "Passa a {m} passi", "Allenati al contrario"],
  pt: [
    "{m} passos desbloqueados!",
    "Passar a {m} passos",
    "Praticar ao contrário",
  ],
};
type State = ReturnType<ReturnType<typeof createRecallJournal>["snapshot"]>;
export function recallCopy(
  language: string,
  n: number,
  state?: State,
  sequence = false,
) {
  const last = sequence ? 8 : 6;
  const labels =
    sequenceCopy[language as keyof typeof sequenceCopy] ?? sequenceCopy.en;
  const q = state?.counts[n] ?? 0;
  const saved = sequence
    ? []
    : (state?.confirmed.filter((r) => sizeOf(r) === n) ?? []);
  const sample = saved.slice(0, 5).map(correctCount);
  const values: Record<string, number> = {
    n,
    q,
    l: n - 2,
    r: recallPolicy.required(n),
    m: Math.min(last, n + 1),
    left: 3 - q,
    hits: sample.reduce<number>((s, c) => s + (c ?? 0), 0),
    total: 5 * n,
  };
  const txt = (i: keyof typeof messages.en) =>
    (sequence && i === "unlock"
      ? labels[0]
      : sequence && i === "advance"
        ? labels[1]
        : (messages[language as keyof typeof messages] ?? messages.en)[i]
    ).replace(/\{(\w+)\}/g, (_, k) => String(values[k]));
  const next = n < last && (q === 3 || (state?.unlocked ?? 3) > n);
  const step = next
    ? "unlock"
    : n === last
      ? q === 3
        ? "mastered"
        : q === 2
          ? "finalOne"
          : "finalLeft"
      : (["three", "two", "one"] as const)[q];
  const index = state?.history.length ?? 0;
  return {
    txt,
    reverseLabel: labels[2],
    q,
    next,
    step: txt(step),
    action: txt(next ? "advance" : "keepGoing"),
    practice: txt("practise"),
    feedback: (hits: number) =>
      txt(
        !state
          ? "signIn"
          : state.failed
            ? "failed"
            : hits < values.r
              ? index % 2
                ? "slow"
                : "retryRound"
              : next && q < 3
                ? "practice"
                : q === 1
                  ? "start"
                  : index % 2
                    ? "good"
                    : "rhythm",
      ),
    stat:
      saved.length >= 5 &&
      saved.length % 5 === 0 &&
      sample.every((c) => c !== null)
        ? txt("stats")
        : null,
  };
}
export function WordRecallStatus({
  language,
  n,
  state,
  sequence = false,
  reverse = false,
  result = false,
  perfect = false,
  retry,
}: {
  language: string;
  n: number;
  state?: State;
  sequence?: boolean;
  reverse?: boolean;
  result?: boolean;
  perfect?: boolean;
  retry: () => void;
  setup?: boolean;
}) {
  const { txt, q, step, feedback, next } = recallCopy(
    language,
    n,
    state,
    sequence,
  );
  const streak = txt(result ? "streak" : "progress");
  const resultStep = !perfect
    ? txt("reset")
    : next || n === (sequence ? 8 : 6)
      ? step
      : q === 2
        ? txt("leftOne")
        : q === 1
          ? txt("leftTwo")
          : null;
  const recorded = state && !state.failed;
  return (
    <span className="block text-base leading-snug font-medium [overflow-wrap:anywhere]">
      <span
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="block"
      >
        {!result && <strong className="block">{txt("stage")}</strong>}
        <span
          role="progressbar"
          aria-label={txt("stage")}
          aria-valuemin={0}
          aria-valuemax={3}
          aria-valuenow={q}
          aria-valuetext={streak}
          className="my-2 flex gap-1"
        >
          {[1, 2, 3].map((i) => (
            <span
              key={i}
              aria-hidden="true"
              className={
                "h-2 flex-1 rounded-full " +
                (q >= i ? "bg-[#6B21A8]" : "bg-[#E6DCEF]")
              }
            />
          ))}
        </span>
        {result && <span className="block">{streak}</span>}
        {(!result || recorded) && (
          <strong className="block">
            {reverse ? txt("practice") : result ? resultStep : step}
          </strong>
        )}
        {result && recorded && !reverse && (
          <span className="block">{feedback(perfect ? n : 0)}</span>
        )}
        <span className="block">
          {!state ? (
            txt("signIn")
          ) : state.failed ? (
            txt("failed")
          ) : state.pending ? (
            txt("pending")
          ) : result ? (
            <span className="sr-only">{txt("saved")}</span>
          ) : null}
        </span>
        {state?.offline && <span className="block">{txt("offline")}</span>}
      </span>
      {state && (state.pending > 0 || state.failed > 0 || state.offline) && (
        <button
          type="button"
          className="min-h-12 underline font-bold"
          onClick={retry}
        >
          {txt("retry")}
        </button>
      )}
    </span>
  );
}

// Keep secondary choices available without competing with the next round.
export function recallResultProps({
  language,
  n,
  hits,
  perfect,
  state,
  retry,
  scoreLabel,
  missedLabel,
  missed,
  themeLabel,
  onTheme,
  onPlay,
  disabled,
}: {
  language: string;
  n: number;
  hits: number;
  perfect: boolean;
  state?: State;
  retry: () => void;
  scoreLabel: string;
  missedLabel: string;
  missed?: string[];
  themeLabel: string;
  onTheme: () => void;
  onPlay: (size: number) => void;
  disabled: boolean;
}) {
  const copy = recallCopy(language, n, state);
  return {
    title: (
      <>
        <span className="sr-only">{scoreLabel} </span>
        <span className="text-[44px] font-extrabold tabular-nums">
          {hits}/{n}
        </span>
      </>
    ),
    summary: (
      <WordRecallStatus
        language={language}
        n={n}
        state={state}
        retry={retry}
        perfect={perfect}
        result
      />
    ),
    continueLabel: copy.action,
    onContinue: () => onPlay(n + Number(copy.next)),
    details: (
      <div className="grid gap-2 text-base">
        {missed?.length ? (
          <p>
            <strong>{missedLabel}</strong> · {missed.join(", ")}
          </p>
        ) : null}
        {copy.stat && <p>{copy.stat}</p>}
        {copy.next && (
          <button
            type="button"
            className="min-h-12 underline font-bold"
            disabled={disabled}
            onClick={() => onPlay(n)}
          >
            {copy.practice}
          </button>
        )}
        <button
          type="button"
          className="min-h-12 underline font-bold"
          disabled={disabled}
          onClick={onTheme}
        >
          {themeLabel}
        </button>
      </div>
    ),
  };
}
