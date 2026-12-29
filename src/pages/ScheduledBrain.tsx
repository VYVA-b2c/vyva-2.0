import { useEffect, useRef, useState, Suspense } from "react";
import {
  BrainCircuit, CalendarDays, CircleCheck, Clock3, Ear, Gamepad2, Layers, Lightbulb,
  MoveHorizontal, Puzzle, Route, ScanFace, Shapes, BookOpen,
} from "lucide-react";
import { WIRED } from "@/games/shared/BrainCoachProgramRunner";
import type { EngineStep } from "@/games/shared/engineSession";
import { setLanguage } from "@/i18n";
import { scheduledBrainCopy } from "./scheduledBrainCopy";
import "./scheduledBrain.css";

type Preview = {
  language: string;
  date: string;
  estimatedMinutes: number;
  activities: { activity: string; level: number; spoken: boolean }[];
};
type Session = {
  session: string;
  language: string;
  playToken: string;
  steps: (EngineStep | { prompt: string; answer?: string | number })[];
};
type Mark = { activity: string; level: number } &
  ({ status: "skipped" | "unscored" } | { status: "scored"; correct: number; possible: number });
type Submission = { index: number; skipped: boolean; raw?: unknown };

const icons: Record<string, typeof Gamepad2> = {
  face_name_match: ScanFace, remember_later: BrainCircuit, memory_match: Puzzle,
  word_recall: BookOpen, sequence_memory: Layers, dual_task_walk: MoveHorizontal,
  listen_closely: Ear, number_trails: Route, category_sort: Shapes,
};

function request(path: string, data: object, signal = AbortSignal.timeout(20000)) {
  return fetch("/api/public/brain/session" + path, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data), credentials: "omit", redirect: "error", cache: "no-store", signal,
  });
}

function SessionHeading({ subtitle }: { subtitle?: string }) {
  return <header className="demo-brain-hero">
    <div><span className="demo-brain-brand">VYVA</span><h1>Brain Coach</h1>{subtitle && <p>{subtitle}</p>}</div>
    <div className="demo-brain-mark"><BrainCircuit size={36} aria-hidden="true" /></div>
  </header>;
}

function Recap({ marks, language, incomplete }: { marks: Mark[]; language: string; incomplete?: "expired" | "unsaved" }) {
  const { labels, locale, activityName } = scheduledBrainCopy(language);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, []);
  const scored = marks.filter(mark => mark.status === "scored");
  const possible = scored.reduce((sum, mark) => sum + mark.possible, 0);
  const correct = scored.reduce((sum, mark) => sum + mark.correct, 0);
  const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  return <main className="demo-brain-page" lang={locale}>
    <article className="demo-brain-card demo-brain-recap">
      <div className="demo-brain-brand">VYVA <span>Brain Coach</span></div>
      <h1 ref={title} tabIndex={-1}>{labels.results}</h1>
      <div className="demo-brain-score">
        {possible > 0 ? <><b>{format.format(Math.round(correct * 100 / possible))}%</b>
          <span>{format.format(correct)} / {possible} {labels.points}</span></> : <strong>{incomplete ? labels.noSavedResults : labels.none}</strong>}
      </div>
      {incomplete ? <p role="alert" className="demo-brain-saved">{labels[incomplete]}</p> :
        <p className="demo-brain-saved"><CircleCheck size={20} aria-hidden="true" />{labels.saved}</p>}
      <h2>{labels.games}</h2>
      <ul className="demo-brain-activities">
        {marks.map((mark, index) => <li key={index}>
          <div><strong>{activityName(mark.activity)}</strong><small>{labels.level} {mark.level}</small></div>
          <span>{mark.status === "scored" ? `${format.format(mark.correct)} / ${mark.possible}` : labels[mark.status]}</span>
        </li>)}
      </ul>
      <aside className="demo-brain-tip"><Lightbulb size={21} aria-hidden="true" />
        <div><h2>{labels.tip}</h2><p>{labels.advice}</p></div>
      </aside>
    </article>
  </main>;
}

export default function ScheduledBrain({ ticket }: { ticket: string }) {
  const [preview, setPreview] = useState<Preview>();
  const [data, setData] = useState<Session>();
  const [marks, setMarks] = useState<Mark[]>([]);
  const [shown, show] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [previewStatus, setPreviewStatus] = useState<"loading" | "ready" | "expired" | "failed">("loading");
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState(false);
  const [saveStatus, setSaveStatus] = useState<"saving" | "failed" | null>(null);
  const [incomplete, setIncomplete] = useState<"expired" | "unsaved">();
  const pending = useRef<Submission | null>(null);
  const sending = useRef(false);
  const startingRef = useRef(false);
  const gameSurface = useRef<HTMLDivElement>(null);
  const index = marks.length;
  const { locale, labels, activityName } = scheduledBrainCopy(data?.language ?? preview?.language ?? navigator.language);

  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      controller.abort();
      setPreviewStatus("failed");
    }, 10000);
    setPreviewStatus("loading");
    request("/preview", { ticket }, controller.signal).then(async response => {
      if (controller.signal.aborted) return;
      if (!response.ok) {
        setPreviewStatus(response.status === 410 ? "expired" : "failed");
        return;
      }
      const value: Preview = await response.json();
      if (controller.signal.aborted) return;
      setPreview(value);
      setPreviewStatus("ready");
    }).catch(() => {
      if (!controller.signal.aborted) setPreviewStatus("failed");
    }).finally(() => clearTimeout(timeout));
    return () => { controller.abort(); clearTimeout(timeout); };
  }, [ticket, attempt]);

  useEffect(() => () => window.speechSynthesis?.cancel(), [index]);
  useEffect(() => {
    if (gameSurface.current) gameSurface.current.inert = saveStatus !== null;
  }, [saveStatus]);

  async function start() {
    if (startingRef.current) return;
    startingRef.current = true;
    setStarting(true);
    setStartError(false);
    try {
      const response = await request("", { ticket });
      if (response.status === 410) {
        setPreviewStatus("expired");
        return;
      }
      if (!response.ok) throw Error();
      const session: Session = await response.json();
      setLanguage(session.language);
      setData(session);
    } catch { setStartError(true); }
    finally {
      startingRef.current = false;
      setStarting(false);
    }
  }

  async function save(submission?: Submission) {
    if (!data || sending.current) return;
    // Retain the original trace in memory until the server confirms the mark.
    pending.current ??= submission ?? null;
    if (!pending.current) return;
    sending.current = true;
    setSaveStatus("saving");
    try {
      const response = await request("/result", { playToken: data.playToken, ...pending.current });
      if (response.status === 410) {
        finishIncomplete("expired");
        return;
      }
      if (!response.ok) throw Error();
      const result: { marks: Mark[] } = await response.json();
      if (!Array.isArray(result.marks) || result.marks.length <= pending.current.index) throw Error();
      setMarks(result.marks);
      pending.current = null;
      show(false);
      setSaveStatus(null);
    } catch { setSaveStatus("failed"); }
    finally { sending.current = false; }
  }

  function finishIncomplete(reason: "expired" | "unsaved") {
    pending.current = null;
    setIncomplete(reason);
  }

  if (!data) {
    return <main className="demo-brain-page" lang={locale}>
      <section className="demo-brain-card" aria-label="Brain Coach">
        <SessionHeading subtitle={labels.intro} />
        <div className="demo-brain-content">
          {previewStatus === "loading" && <p role="status">{labels.loading}</p>}
          {previewStatus === "expired" && <p role="alert">{labels.unavailable}</p>}
          {previewStatus === "failed" && <>
            <p role="alert">{labels.error}</p>
            <button type="button" onClick={() => setAttempt(value => value + 1)}>{labels.retry}</button>
          </>}
          {previewStatus === "ready" && preview && <>
            <p className="demo-brain-date"><CalendarDays size={19} aria-hidden="true" />
              {new Intl.DateTimeFormat(locale, { timeZone: "Europe/Paris", weekday: "short", day: "numeric",
                month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(preview.date))}
            </p>
            <div className="demo-brain-stats">
              <div><Gamepad2 aria-hidden="true" /><strong>{preview.activities.length}</strong><span>{labels.activities}</span></div>
              <div><Clock3 aria-hidden="true" /><strong>{preview.estimatedMinutes} min</strong><span>{labels.time}</span></div>
            </div>
            <h2>{labels.planned}</h2>
            <ul className="demo-brain-activities">
              {preview.activities.map(({ activity, level, spoken }, position) => {
                const Icon = icons[activity] ?? (spoken ? Ear : Gamepad2);
                return <li key={position}><span className="demo-brain-icon"><Icon size={22} aria-hidden="true" /></span>
                  <div><strong>{activityName(activity)}</strong><small>{labels.level} {level}</small></div></li>;
              })}
            </ul>
            {startError && <p role="alert">{labels.error}</p>}
            <button type="button" disabled={starting} onClick={() => void start()}>
              {starting ? labels.loading : labels.start}
            </button>
          </>}
        </div>
      </section>
    </main>;
  }

  const step = data.steps[index];
  if (!step || incomplete) return <Recap marks={marks} language={data.language} incomplete={incomplete} />;
  const Game = "activity_key" in step ? WIRED[step.activity_key] : undefined;
  return <>
    <div ref={gameSurface}>
      {Game && "activity_key" in step ? <Suspense fallback={<p role="status">{labels.loading}</p>}>
        <Game key={index} engineStep={step} userId={data.session}
          onEngineTrace={raw => save({ index, skipped: false, raw })}
          onExit={() => void save({ index, skipped: true })} />
      </Suspense> : "prompt" in step ? <main className="demo-brain-page" lang={locale}>
        <section className="demo-brain-card"><SessionHeading /><div className="demo-brain-content">
          <p>{step.prompt}</p>
          {"speechSynthesis" in window && <button type="button" onClick={() => {
            const utterance = new SpeechSynthesisUtterance(step.prompt);
            utterance.lang = locale;
            speechSynthesis.cancel();
            speechSynthesis.speak(utterance);
          }}>{labels.listen}</button>}
          {step.answer != null && !shown ? <button type="button" onClick={() => show(true)}>{labels.reveal}</button> :
            <><p>{step.answer}</p><button type="button" onClick={() => void save({ index, skipped: false })}>{labels.next}</button></>}
        </div></section>
      </main> : <p role="alert">{labels.unavailable}</p>}
    </div>
    {saveStatus && <div className="demo-brain-save" lang={locale}>
      <section className="demo-brain-card demo-brain-content" aria-live="polite">
        {saveStatus === "saving" ? <p role="status">{labels.saving}</p> : <>
          <p role="alert">{labels.saveError}</p>
          <button type="button" autoFocus onClick={() => void save()}>{labels.retry}</button>
          <button type="button" className="demo-brain-finish" onClick={() => finishIncomplete("unsaved")}>{labels.finishWithoutSaving}</button>
        </>}
      </section>
    </div>}
  </>;
}
