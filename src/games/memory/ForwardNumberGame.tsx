import { useState, useEffect, useRef } from "react";
import { Delete } from "lucide-react";
import { cn } from "@/lib/utils";
import { scoreNumberMemoryRounds } from "@/games/memory/numberMemoryData";
import { BrainCoachActivityShell } from "@/components/brain/BrainCoachFlowShell";
import BrainGameCompletionDialog from "@/games/shared/BrainGameCompletionDialog";
import { COPY, NumberMemoryMotif } from "./NumberMemoryGame";
import { useNumberJournal } from "./wordRecallJournal";
import { recallCopy } from "./WordRecallStatus";
import { forwardVersion, nextDigits } from "./numberProgress";
import type { LanguageCode } from "@/i18n/languages";
const words = {
  es: "Memoria de números|dígitos|Racha|Repite los dígitos en el mismo orden.|Ocultar y responder|Recuerda estos dígitos|Faltan 3 rondas perfectas|Faltan 2 rondas perfectas|Falta 1 ronda perfecta|¡Buen comienzo!|¡Una más!|¡Nivel superado!|¡Reto completado!|Racha a cero. Conservas tu nivel.|Volver a jugar|Pasar a|Sin guardar|Cerrar|Inicio",
  en: "Number Memory|digits|Streak|Repeat the digits in the same order.|Hide and answer|Remember these digits|3 perfect rounds to go|2 perfect rounds to go|1 perfect round to go|Great start!|One more!|Level complete!|Challenge complete!|Streak reset. You keep your level.|Play again|Move to|Not saved|Close|Home",
  fr: "Mémoire des nombres|chiffres|Série|Répétez les chiffres dans le même ordre.|Masquer et répondre|Retenez ces chiffres|Encore 3 manches parfaites|Encore 2 manches parfaites|Encore 1 manche parfaite|Bon début !|Encore une !|Niveau réussi !|Défi réussi !|Série à zéro. Niveau conservé.|Rejouer|Passer à|Non enregistré|Fermer|Accueil",
  de: "Zahlengedächtnis|Ziffern|Serie|Wiederhole die Ziffern in derselben Reihenfolge.|Ausblenden und antworten|Merke dir diese Ziffern|Noch 3 perfekte Runden|Noch 2 perfekte Runden|Noch 1 perfekte Runde|Guter Start!|Noch eine!|Stufe geschafft!|Ziel erreicht!|Serie zurückgesetzt. Deine Stufe bleibt.|Nochmal spielen|Weiter mit|Nicht gespeichert|Schließen|Start",
  it: "Memoria dei numeri|cifre|Serie|Ripeti le cifre nello stesso ordine.|Nascondi e rispondi|Ricorda queste cifre|Mancano 3 round perfetti|Mancano 2 round perfetti|Manca 1 round perfetto|Ottimo inizio!|Ancora uno!|Livello superato!|Sfida completata!|Serie azzerata. Mantieni il livello.|Gioca ancora|Passa a|Non salvato|Chiudi|Inizio",
  pt: "Memória de números|dígitos|Série|Repita os dígitos na mesma ordem.|Ocultar e responder|Memorize estes dígitos|Faltam 3 rondas perfeitas|Faltam 2 rondas perfeitas|Falta 1 ronda perfeita|Bom começo!|Só mais uma!|Nível concluído!|Desafio concluído!|Série a zero. Mantém o nível.|Jogar novamente|Passar a|Não guardado|Fechar|Início",
};

export default function ForwardNumberGame({
  lang,
  owner,
  onBack,
}: {
  lang: LanguageCode;
  owner: string;
  onBack: () => void;
}) {
  const journal = useNumberJournal(owner)!;
  return <NumberRound journal={journal} lang={lang} owner={owner} onBack={onBack} />;
}

export function ScheduledForward({digits,onExit,onTrace}:{digits:string;onExit:()=>void;onTrace:(answer:string)=>void}){
  return <NumberRound lang="en" owner="" onBack={onExit} scheduled={{digits,onTrace}} />;
}
function NumberRound({lang,owner,onBack,journal,scheduled}:{
  lang:LanguageCode;owner:string;onBack:()=>void;journal?:NonNullable<ReturnType<typeof useNumberJournal>>;
  scheduled?:{digits:string;onTrace:(answer:string)=>void}
}){
  const state = journal?.snapshot() ?? {unlocked:scheduled!.digits.length,counts:{} as Record<number,number>,loading:false,failed:0,pending:0,offline:false};
  const { txt } = recallCopy(lang, 3);
  const t = words[lang].split("|"),
    copy = COPY[lang],
    isDark = false;
  const [phase, go] = useState("intro"),
    [digits, setDigits] = useState(""),
    [answer, setAnswer] = useState(""),
    [result, setResult] = useState<{
      n: number;
      exact: boolean;
      correct: number;
      a: string;
    } | null>(null);
  const locked = useRef(false),
    started = useRef(0);
  const recent = useRef<string[]>([]);
  const n = digits.length || state.unlocked,
    q = state.counts[n] ?? 0,
    answerLength = n,
    currentRound = {
      id: "forward",
      mode: "forward" as const,
      digits,
      presentationMsPerDigit: 0,
    },
    appendDigit = (d: string) => setAnswer((a) => (a.length < n ? a + d : a));
  const home = () => {
    setDigits("");
    setAnswer("");
    setResult(null);
    go("intro");
  };
  function start() {
    if(scheduled){
      setDigits(scheduled.digits);
      setAnswer("");
      locked.current=false;
      go("study");
      return;
    }
    const length = journal!.snapshot().unlocked;
    const key = "vyva.number.recent." + encodeURIComponent(owner);
    try {
      const saved = JSON.parse(localStorage.getItem(key) || "[]");
      if (Array.isArray(saved))
        recent.current = saved.filter((d) => typeof d === "string");
    } catch { /* The in-memory list still prevents repeats when storage is unavailable. */ }
    const d = nextDigits(length, recent.current);
    recent.current = [d, ...recent.current].slice(0, 100);
    try {
      localStorage.setItem(key, JSON.stringify(recent.current));
    } catch { /* The in-memory list still prevents repeats when storage is unavailable. */ }
    started.current = Date.now();
    setDigits(d);
    setAnswer("");
    setResult(null);
    locked.current = false;
    go("study");
  }
  function finishAnswer(a: string) {
    if (locked.current || phase !== "answer") return;
    locked.current = true;
    if(scheduled){scheduled.onTrace(a);return;}
    const score = scoreNumberMemoryRounds([currentRound], [a]);
    const id = crypto.randomUUID();
    journal!.record({
      userId: owner,
      clientResultId: id,
      gameType: "number_memory",
      cognitiveDomain: "working_memory",
      variantId: "forward-" + id,
      language: lang,
      level: n - 2,
      completedAt: new Date().toISOString(),
      durationSeconds: Math.max(
        1,
        Math.round((Date.now() - started.current) / 1000),
      ),
      mistakes: score.mistakes,
      score: score.accuracy,
      accuracy: score.accuracy,
      metadata: {
        roundVersion: forwardVersion,
        roundCount: 1,
        totalDigitCount: n,
        correctDigitCount: score.correctDigitCount,
        exactRoundCount: score.exactRoundCount,
        presentationMode: "visual",
        responseMode: "keypad",
      },
    });
    setResult({
      n,
      exact: score.exactRoundCount === 1,
      correct: score.correctDigitCount,
      a,
    });
    go("done");
  }
  useEffect(() => {
    window.scrollTo(0, 0);
    document
      .querySelector<HTMLElement>("#num-title")
      ?.focus({ preventScroll: true });
  }, [phase]);
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (phase !== "answer" || (e.target as HTMLElement)?.tagName === "SELECT")
        return;
      if (/^\d$/.test(e.key)) appendDigit(e.key);
      if (e.key === "Backspace") {
        e.preventDefault();
        setAnswer((x) => x.slice(0, -1));
      }
      if (
        e.key === "Enter" &&
        answer.length === n &&
        (e.target as HTMLElement)?.tagName !== "BUTTON"
      )
        finishAnswer(answer);
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  });
  if (state.loading)
    return (
      <div role="status" className="p-6 text-center">
        {t[0]}…
      </div>
    );
  const advance = state.unlocked > n;
  const status = (num: number, c: number) => (
    <span className="block text-base font-semibold" aria-live="polite">
      <span className="flex flex-wrap justify-between gap-1">
        <strong>
          {copy.level} {num - 2} · {num} {t[1]}
        </strong>
        <span>
          {t[2]} {c}/3
        </span>
      </span>
      <span
        role="progressbar"
        aria-label={t[2]}
        aria-valuenow={c}
        aria-valuemin={0}
        aria-valuemax={3}
        className="my-2 flex gap-1"
      >
        {[1, 2, 3].map((i) => (
          <span
            key={i}
            style={{
              height: 9,
              flex: 1,
              borderRadius: 8,
              background: i <= c ? "#6B21A8" : "#E6DCEF",
            }}
          />
        ))}
      </span>
      {state.failed ? (
        <strong role="alert">{txt("failed")}</strong>
      ) : c < 3 ? (
        t[6 + c]
      ) : null}
      {(state.failed > 0 || state.pending > 0 || state.offline) && (
        <span className="block">
          {!state.failed && (state.pending ? txt("pending") : txt("offline"))}{" "}
          <button
            type="button"
            className="min-h-12 underline"
            onClick={() => void journal?.refresh()}
          >
            {txt("retry")}
          </button>
        </span>
      )}
    </span>
  );
  const primary =
    "mt-5 min-h-[60px] w-full rounded-full bg-vyva-purple px-4 text-[20px] font-black text-white shadow-vyva-card";
  if (result)
    return (
      <BrainGameCompletionDialog
        showCompletionMark={result.exact}
        title={
          <span style={{ fontSize: 42 }}>
            {result.correct}/{result.n}
          </span>
        }
        summary={
          <span className="block">
            {status(result.n, q)}
            {!state.failed && (
              <strong className="mt-3 block">
                {!result.exact
                  ? t[13]
                  : t[q === 3 ? (advance ? 11 : 12) : 8 + q]}
              </strong>
            )}
            {!result.exact && (
              <span className="mt-3 block text-base">
                {copy.expected} · <b>{digits}</b>
                <br />
                {copy.yourAnswer} · {result.a || copy.noAnswer}
              </span>
            )}
          </span>
        }
        continueLabel={
          advance ? t[15] + " " + state.unlocked + " " + t[1] : t[14]
        }
        onContinue={start}
        onClose={home}
        closeLabel={t[17]}
      />
    );
  return (
    <BrainCoachActivityShell
      title={t[0]}
      appearance="light"
      onBack={phase === "intro" ? onBack : home}
      backLabel={t[18]}
      action={<span />}
      className="[&_header_h1]:whitespace-normal [&_header_h1]:text-[clamp(18px,5vw,24px)] max-[371px]:[&>div]:px-4"
      presentationId="brain_coach.activity_session.memory.number_memory.touch"
      sceneId="number_memory"
      sceneKind="playing"
      sceneLayout="card_grid"
    >
      <section className="mx-auto w-full max-w-[520px] rounded-[26px] border border-[#E8DDF2] bg-white p-3 sm:p-4 text-center shadow-vyva-card">
        {status(n, q)}
        {phase === "intro" && (
          <div className="pt-5">
            <NumberMemoryMotif compact />
            <h2
              id="num-title"
              tabIndex={-1}
              className="mt-4 font-display text-[22px] font-semibold leading-tight"
            >
              {t[3]}
            </h2>
            <button className={primary} onClick={start}>
              {copy.showNumbers}
            </button>
          </div>
        )}
        {phase === "study" && (
          <>
            <h2
              id="num-title"
              tabIndex={-1}
              className="mt-5 font-display text-[22px] font-semibold"
            >
              {t[5]}
            </h2>
            <div
              data-testid="number-digits"
              aria-live="polite"
              style={{
                marginTop: 16,
                padding: "32px 5px",
                borderRadius: 22,
                display: "flex",
                justifyContent: "center",
                background: "#F6EEFF",
                color: "#632298",
                fontWeight: 800,
                fontSize: "clamp(28px," + Math.min(12, 65 / n) + "vw,50px)",
              }}
            >
              {[...digits].map((d, i) => (
                <span key={i} style={{ width: "1em" }}>
                  {d}
                </span>
              ))}
            </div>
            <button className={primary} onClick={() => go("answer")}>
              {t[4]}
            </button>
          </>
        )}
        {phase === "answer" && (
          <div className="pt-3 text-center">
            <p
              id="num-title"
              tabIndex={-1}
              className="font-display text-[22px] font-semibold"
              style={{ color: "#6D28D9" }}
            >
              {copy[currentRound.mode]}
            </p>
            <h2 className="sr-only">{copy.enterAnswer}</h2>
            <div
              role="status"
              aria-label={copy.enterAnswer}
              className="mt-3 flex min-h-[60px] items-center justify-center gap-1 rounded-[20px] border border-[#DCCDED] bg-[#FBF8FF] px-3"
            >
              {Array.from({ length: answerLength }, (_, index) => (
                <span
                  key={index}
                  className={cn(
                    "grid h-11 min-w-0 max-w-9 flex-1 place-items-center border-b-2 font-mono text-[24px] font-black text-[#241C30]",
                    answer[index] ? "border-vyva-purple" : "border-[#CFC1DB]",
                  )}
                >
                  {answer[index] ?? ""}
                </span>
              ))}
            </div>
            <div className="mx-auto mt-3 grid max-w-[430px] grid-cols-3 gap-2">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((digit) => (
                <button
                  key={digit}
                  type="button"
                  onClick={() => appendDigit(digit)}
                  className="min-h-[50px] rounded-[17px] border border-[#E4D9ED] bg-white text-[25px] font-black text-[#241C30] shadow-sm active:bg-[#F4EAFF]"
                >
                  {digit}
                </button>
              ))}
              <button
                type="button"
                aria-label={copy.clear}
                onClick={() => setAnswer("")}
                className="min-h-[50px] rounded-[17px] border border-[#E4D9ED] bg-[#FAF7FC] text-[14px] font-black text-vyva-text-2"
              >
                {copy.clear}
              </button>
              <button
                type="button"
                onClick={() => appendDigit("0")}
                className="min-h-[50px] rounded-[17px] border border-[#E4D9ED] bg-white text-[25px] font-black text-[#241C30] shadow-sm"
              >
                0
              </button>
              <button
                type="button"
                aria-label={copy.delete}
                onClick={() => setAnswer((current) => current.slice(0, -1))}
                className="grid min-h-[50px] place-items-center rounded-[17px] border border-[#E4D9ED] bg-[#FAF7FC] text-vyva-purple"
              >
                <Delete size={23} />
              </button>
            </div>
            <button
              type="button"
              disabled={answer.length !== n}
              onClick={() => finishAnswer(answer)}
              className="mt-3 min-h-[54px] w-full rounded-full bg-vyva-purple px-6 text-[20px] font-black text-white shadow-vyva-card disabled:cursor-not-allowed disabled:opacity-40"
            >
              {copy.submit}
            </button>
            <button
              type="button"
              onClick={() => finishAnswer("")}
              className={cn(
                "mt-2 min-h-[48px] px-5 text-[16px] font-black underline underline-offset-4",
                isDark ? "text-[#DCC8F8]" : "text-vyva-purple",
              )}
            >
              {copy.notSure}
            </button>
          </div>
        )}
      </section>
    </BrainCoachActivityShell>
  );
}
