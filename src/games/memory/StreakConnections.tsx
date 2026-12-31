import { useEffect, useRef, useState } from "react";
import { BriefcaseBusiness, Clock3, MapPin } from "lucide-react";
import { BrainCoachActivityShell } from "@/components/brain/BrainCoachFlowShell";
import type { LanguageCode } from "@/i18n/languages";
import BrainGameCompletionDialog from "../shared/BrainGameCompletionDialog";
import { COPY } from "./ConnectionsGame";
import {
  connectionsVersion,
  content,
  createPlans,
} from "./connectionsProgress";
import { useConnectionsJournal } from "./wordRecallJournal";
import { recallCopy } from "./WordRecallStatus";

const icons = [MapPin, BriefcaseBusiness, Clock3];
const primary =
  "mt-4 min-h-14 w-full rounded-full bg-vyva-purple px-5 py-3 text-xl font-black text-white";
const option =
  "min-h-14 rounded-2xl border-2 border-[#ebe4dc] bg-white p-3 text-lg font-bold shadow-sm active:bg-purple-50 disabled:opacity-40";
type Props = { owner: string; lang: LanguageCode; onBack: () => void };
type Round = ReturnType<typeof createPlans> & { id: string; start: number };

export default function StreakConnections({ owner, lang, onBack }: Props) {
  const journal = useConnectionsJournal(owner)!;
  const state = journal.snapshot();
  const [round, setRound] = useState<Round | null>(null);
  const [phase, setPhase] = useState<"study" | "pause" | "answer" | "done">(
    "study",
  );
  const [removed, setRemoved] = useState<number[]>([]);
  const [retry, setRetry] = useState(false);
  const [answers, setAnswers] = useState<(string | null)[]>([]);
  const heading = useRef<HTMLHeadingElement>(null);
  const finished = useRef(false);
  const recent = useRef<string[]>([]);
  const c = COPY[lang],
    t = content[lang],
    { txt } = recallCopy(lang, 3);
  const stage = state.unlocked;
  useEffect(() => {
    if (state.loading || round) return;
    const seen = journal
      .snapshot()
      .history.map((r) => r.metadata?.planSignature)
      .filter((s): s is string => typeof s === "string");
    const next = createPlans(
      stage,
      lang,
      [...recent.current, ...seen].slice(0, 48),
    );
    recent.current = [next.signature, ...recent.current].slice(0, 48);
    finished.current = false;
    setRound({ ...next, start: Date.now(), id: crypto.randomUUID() });
  }, [journal, lang, round, stage, state.loading]);
  useEffect(() => {
    if (round && phase !== "done") {
      window.scrollTo(0, 0);
      heading.current?.focus({ preventScroll: true });
    }
  }, [round, phase, answers.length]);
  if (!round)
    return (
      <div role="status" className="p-6 text-center">
        {t.title}…
      </div>
    );
  const { people, questions, numbers, level } = round;
  const q = state.counts[level] ?? 0;
  const mistakes = questions.filter((item, i) => answers[i] !== item.correct);
  const current = questions[answers.length];
  const up = stage > level;
  function restart() {
    setRound(null);
    setAnswers([]);
    setRemoved([]);
    setRetry(false);
    setPhase("study");
  }
  function answer(value: string | null) {
    if (!round || finished.current || phase !== "answer") return;
    const all = [...answers, value];
    setAnswers(all);
    if (all.length < questions.length) return;
    finished.current = true;
    const correctCount = questions.filter(
      (item, i) => item.correct === all[i],
    ).length;
    const accuracy = Math.round((100 * correctCount) / questions.length);
    journal.record({
      userId: owner,
      gameType: "association_memory",
      language: lang,
      level,
      cognitiveDomain: "associative_memory",
      variantId: "connections-" + round.id,
      clientResultId: round.id,
      completedAt: new Date().toISOString(),
      durationSeconds: Math.max(
        1,
        Math.round((Date.now() - round.start) / 1000),
      ),
      mistakes: questions.length - correctCount,
      accuracy,
      score: accuracy,
      metadata: {
        roundVersion: connectionsVersion,
        questionCount: questions.length,
        correctCount,
        associationCount: people.length,
        planSignature: round.signature,
      },
    });
    setPhase("done");
  }
  const status = (
    <span
      className="block rounded-2xl bg-[#f7f2ff] p-4 text-base text-[#422063]"
      aria-live="polite"
    >
      <span className="flex flex-wrap justify-between gap-1">
        <strong>
          {t.level} {level} / 5
        </strong>
        <span>
          {t.streak} {q}/3
        </span>
      </span>
      <span
        role="progressbar"
        aria-label={t.streak}
        aria-valuenow={q}
        aria-valuemin={0}
        aria-valuemax={3}
        className="my-2 flex gap-1"
      >
        {[1, 2, 3].map((n) => (
          <span
            key={n}
            className={
              "h-2.5 flex-1 rounded-full " +
              (n <= q ? "bg-vyva-purple" : "bg-[#e6dcef]")
            }
          />
        ))}
      </span>
      {q < 3 ? t.remaining[q] : t.feedback[level === 5 ? 3 : 2]}
      {(state.failed > 0 || state.offline || state.pending > 0) && (
        <span className="mt-1 block" role="status">
          {state.failed
            ? txt("failed")
            : state.pending
              ? txt("pending")
              : txt("offline")}{" "}
          <button
            type="button"
            className="min-h-11 underline"
            onClick={() => void journal.refresh()}
          >
            {txt("retry")}
          </button>
        </span>
      )}
    </span>
  );
  if (phase === "done")
    return (
      <BrainGameCompletionDialog
        showCompletionMark={!mistakes.length}
        title={
          <span className="text-4xl">
            {questions.length - mistakes.length}/{questions.length}
          </span>
        }
        summary={
          <span className="block">
            {status}
            {!state.failed && q < 3 && (
              <strong className="mt-3 block">
                {mistakes.length ? t.feedback[4] : q ? t.feedback[q - 1] : null}
              </strong>
            )}
          </span>
        }
        details={
          mistakes.length ? (
            <div>
              <p className="py-3 font-bold">{c.missed}</p>
              {mistakes.map((m, i) => (
                <p key={i} className="my-3">
                  {m.prompt} {m.hint}
                  <br />
                  <strong>{m.correct}</strong>
                </p>
              ))}
            </div>
          ) : null
        }
        continueLabel={up ? c.nextLevel + " · " + stage : t.again}
        onContinue={restart}
        onClose={restart}
        closeLabel={t.back}
      />
    );
  return (
    <BrainCoachActivityShell
      title={t.title}
      appearance="light"
      onBack={phase === "study" ? onBack : restart}
      backLabel={t.back}
      action={<span />}
      presentationId="brain_coach.activity_session.memory.association_memory.touch"
      sceneId="brain_coach.activity_session.memory.association_memory"
    >
      <div className="mx-auto w-full max-w-xl pb-6 text-vyva-text-1">
        {phase === "study" ? (
          status
        ) : phase === "answer" ? (
          <p className="text-center font-semibold">
            {c.question} {answers.length + 1} / {questions.length}
          </p>
        ) : null}
        <h2
          tabIndex={-1}
          ref={heading}
          className="my-4 text-center text-2xl font-black outline-none"
        >
          {phase === "study" ? (
            c.study
          ) : phase === "pause" ? (
            c.reset
          ) : (
            <>
              {current.prompt}
              <span className="block text-vyva-purple">{current.hint}</span>
            </>
          )}
        </h2>
        {phase === "study" ? (
          <>
            <div className="grid gap-2">
              {people.map(([name, ...plan]) => (
                <article
                  key={name}
                  className="flex items-center gap-3 rounded-2xl border border-[#ebe4dc] bg-white p-3 shadow-sm"
                >
                  <span
                    aria-hidden="true"
                    className="grid size-12 shrink-0 place-items-center rounded-full bg-purple-100 text-xl font-black text-vyva-purple"
                  >
                    {name[0]}
                  </span>
                  <div>
                    <h3 className="text-xl font-black">{name}</h3>
                    {plan.map((value, i) => {
                      const Icon = icons[i];
                      return (
                        <p key={i} className="flex items-center gap-2 text-lg">
                          <Icon
                            aria-hidden="true"
                            size={18}
                            color={["#0f766e", "#b45309", "#2563eb"][i]}
                          />
                          {value}
                        </p>
                      );
                    })}
                  </div>
                </article>
              ))}
            </div>
            <button
              type="button"
              data-testid="connections-begin"
              className={primary}
              onClick={() => setPhase(numbers.length ? "pause" : "answer")}
            >
              {c.startRecall}
            </button>
          </>
        ) : phase === "pause" ? (
          <>
            <p className="mb-4 text-center text-lg">{c.resetHint}</p>
            <div className="flex flex-wrap justify-center gap-2">
              {numbers.map((n) => (
                <button
                  type="button"
                  key={n}
                  className={option + " min-w-14"}
                  disabled={removed.includes(n)}
                  onClick={() => {
                    if (
                      n !==
                      Math.min(...numbers.filter((x) => !removed.includes(x)))
                    ) {
                      setRetry(true);
                      return;
                    }
                    setRetry(false);
                    setRemoved([...removed, n]);
                    if (removed.length + 1 === numbers.length)
                      setPhase("answer");
                  }}
                >
                  {n}
                </button>
              ))}
            </div>
            <p role="status" className="mt-4 text-center">
              {retry ? c.resetTry : ""}
            </p>
          </>
        ) : (
          <div key={answers.length} className="grid gap-3">
            {current.choices.map((value) => (
              <button
                type="button"
                className={option}
                key={value}
                onClick={() => answer(value)}
              >
                {value}
              </button>
            ))}
            <button
              type="button"
              data-testid="connections-skip"
              className="min-h-12 font-bold text-vyva-purple underline"
              onClick={() => answer(null)}
            >
              {c.notSure}
            </button>
          </div>
        )}
      </div>
    </BrainCoachActivityShell>
  );
}
