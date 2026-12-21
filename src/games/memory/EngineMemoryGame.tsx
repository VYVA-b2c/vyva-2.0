import { coachActionClass } from "../shared/CoachIntro";
import MemoryMatchVisual from "./MemoryMatchVisual";
import type { VisualMemoryVisual } from "./visualMemoryJourney";
import { useEffect, useMemo, useRef, useState } from "react";
import type { EngineStep } from "../shared/engineSession";
import { trace } from "../shared/engineSession";

type Props = {
  userId: string;
  engineStep: EngineStep;
  onEngineTrace: (rawResponse: unknown) => void | Promise<void>;
  onExit: () => void;
};

type PairItem = { id: string; label?: string; emoji?: string; visual?: VisualMemoryVisual };
type Tile = { id: string; emoji?: string; label?: string; color?: string };

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

function pairItems(value: unknown): PairItem[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is PairItem => Boolean(entry && typeof entry === "object" && typeof (entry as PairItem).id === "string"));
}

function tiles(value: unknown): Tile[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is Tile => Boolean(entry && typeof entry === "object" && typeof (entry as Tile).id === "string"));
}

const studyPrompts = {
  en: ["Remember these words.", "Remember these words and which came first.", "Remember the words in order."],
  de: ["Merken Sie sich diese Wörter.", "Merken Sie sich alle Wörter und das erste Wort.", "Merken Sie sich die Wörter in der gezeigten Reihenfolge."],
  es: ["Recuerda estas palabras.", "Recuerda las palabras y cuál aparece primero.", "Recuerda las palabras en orden."],
  fr: ["Retenez ces mots.", "Retenez ces mots et repérez le premier.", "Retenez les mots dans l’ordre."],
  it: ["Ricorda queste parole.", "Ricorda le parole e quale viene prima.", "Ricorda le parole in ordine."],
  pt: ["Memorize estas palavras.", "Memorize as palavras e qual aparece primeiro.", "Memorize as palavras por ordem."],
} as const;

const labels = {
  it: ["Trova le coppie","Ricorda le parole","Sequenze","Esci","Sono pronto","Fine","Mostra sequenza","Osserva","Tocca a te","Tocca due carte per trovare le coppie.","Tocca le parole che hai visto.","Seleziona tutte le parole iniziando dalla prima.","Tocca le parole in ordine."],
  en: ["Memory Match","Word Recall","Sequence Memory","Exit","I’m ready","Finish","Show sequence","Watch carefully","Your turn","Tap two cards at a time. Find all the pairs.","Tap the words you saw.","Tap all the words you saw. Start with the first.","Tap the words in the same order."],
  de: ["Paare finden","Wörter merken","Reihenfolge merken","Beenden","Ich bin bereit","Fertig","Folge zeigen","Genau hinsehen","Sie sind dran","Drehen Sie zwei Karten um. Finden Sie alle Paare.","Wählen Sie alle gezeigten Wörter aus.","Wählen Sie alle Wörter aus. Beginnen Sie mit dem ersten gezeigten Wort.","Wählen Sie die Wörter in der gezeigten Reihenfolge aus."],
  es: ["Encontrar parejas","Recordar palabras","Recordar secuencias","Salir","Ya puedo responder","Terminar","Ver secuencia","Observe con atención","Su turno","Toca dos cartas para encontrar parejas.","Seleccione todas las palabras que vio.","Seleccione todas las palabras, empezando por la primera que vio.","Seleccione las palabras en el orden en que aparecieron."],
  fr: ["Jeu de paires","Rappel de mots","Mémoire des séquences","Quitter","Je peux répondre","Terminer","Voir la séquence","Observez bien","À vous","Retournez deux cartes pour trouver les paires.","Sélectionnez tous les mots affichés.","Sélectionnez tous les mots en commençant par le premier affiché.","Sélectionnez les mots dans leur ordre d’apparition."],
  pt: ["Encontrar pares","Recordar palavras","Recordar sequências","Sair","Já posso responder","Terminar","Ver sequência","Observe com atenção","A sua vez","Vire duas cartas para encontrar os pares.","Selecione todas as palavras que viu.","Selecione todas as palavras, começando pela primeira que viu.","Selecione as palavras pela ordem em que apareceram."],
} as const;

function copy(step: EngineStep) {
  const language = step.content?.language?.split("-")[0] ?? "en";
  const locale = Object.hasOwn(labels, language) ? language as keyof typeof labels : "en";
  const [pairs, words, sequence, exit, ready, finish, start, watch, turn, match, recall, first, order] = labels[locale];
  return { pairs, words, sequence, exit, ready, finish, start, watch, turn, match, recall, first, order, study: studyPrompts[locale] };
}

const sequenceGuides = {
  it: { watch: "Guarda le immagini.", forward: "Poi toccale nello stesso ordine.", reverse: "Poi toccale in ordine inverso.", tap: "Tocca le immagini nello stesso ordine.", tapReverse: "Tocca le immagini in ordine inverso.", undo: "Annulla", submit: "Controlla", selected: "Immagini scelte", error: "Salvataggio non riuscito. Riprova." },
  en: { watch: "Watch the pictures.", forward: "Then tap them in order.", reverse: "Then tap them in reverse order.", tap: "Tap the pictures in the same order.", tapReverse: "Tap the pictures in reverse order.", undo: "Undo", submit: "Check answer", selected: "Pictures selected", error: "Could not save. Please try again." },
  de: { watch: "Sehen Sie zu, wie die Bilder nacheinander erscheinen.", forward: "Tippen Sie danach auf dieselben Bilder in derselben Reihenfolge.", reverse: "Tippen Sie danach in umgekehrter Reihenfolge auf die Bilder.", tap: "Tippen Sie in derselben Reihenfolge auf die Bilder.", tapReverse: "Tippen Sie in umgekehrter Reihenfolge auf die Bilder.", undo: "Rückgängig", submit: "Antwort prüfen", selected: "Bilder ausgewählt", error: "Speichern fehlgeschlagen. Bitte erneut versuchen." },
  es: { watch: "Observe cómo aparecen las imágenes una por una.", forward: "Después, toque las mismas imágenes en el mismo orden.", reverse: "Después, toque las imágenes en orden inverso.", tap: "Toque las imágenes en el mismo orden.", tapReverse: "Toque las imágenes en orden inverso.", undo: "Deshacer", submit: "Comprobar respuesta", selected: "Imágenes seleccionadas", error: "No se pudo guardar. Inténtelo de nuevo." },
  fr: { watch: "Regardez les images apparaître une par une.", forward: "Puis touchez les mêmes images dans le même ordre.", reverse: "Puis touchez les images dans l'ordre inverse.", tap: "Touchez les images dans le même ordre.", tapReverse: "Touchez les images dans l'ordre inverse.", undo: "Annuler", submit: "Vérifier la réponse", selected: "Images sélectionnées", error: "Impossible d'enregistrer. Veuillez réessayer." },
  pt: { watch: "Observe as imagens a aparecerem uma a uma.", forward: "Depois, toque nas mesmas imagens pela mesma ordem.", reverse: "Depois, toque nas imagens pela ordem inversa.", tap: "Toque nas imagens pela mesma ordem.", tapReverse: "Toque nas imagens pela ordem inversa.", undo: "Desfazer", submit: "Verificar resposta", selected: "Imagens selecionadas", error: "Não foi possível guardar. Tente novamente." },
} as const;

function shuffled<T>(items: T[]) {
  for (let i=items.length-1; i>0; i--) {
    const j=Math.floor(Math.random()*(i+1));
    [items[i],items[j]]=[items[j],items[i]];
  }
  return items;
}

function titleFor(activity: string): string {
  if (activity === "memory_match") return "Memory Match";
  if (activity === "word_recall") return "Word Recall";
  return "Sequence Memory";
}

function Frame({ exit = "Exit", title, prompt, onExit, children }: { exit?: string; title: string; prompt?: string; onExit: () => void; children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-[#F9F5FC] px-3 py-4 text-[#2F2038]" data-testid="engine-memory-game">
      <div className="engine-memory-body mx-auto max-w-2xl space-y-4 rounded-[26px] border border-[#E7D8F3] bg-white p-4 shadow-vyva-card sm:p-6">
        <div className="engine-memory-header flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-black">{title}</h1>
            {prompt ? <p className="mt-2 text-balance text-[19px] font-bold leading-snug text-[#2B2233]">{prompt}</p> : null}
          </div>
          <button type="button" className="engine-memory-exit rounded-full border px-4 py-2" onClick={onExit}>{exit}</button>
        </div>
        {children}
      </div>
    </main>
  );
}

function MemoryMatch({ step, onSubmit, onExit }: { step: EngineStep; onSubmit: Props["onEngineTrace"]; onExit: () => void }) {
  const ui = copy(step);
  const payload = useMemo(() => step.content?.payload ?? {}, [step.content]);
  const items = useMemo(() => pairItems(payload.pair_items ?? payload.pairItems), [payload]);
  const deck = useMemo(() => shuffled([
    ...items.map((item) => ({ ...item, copy: "a" })),
    ...[...items].reverse().map((item) => ({ ...item, copy: "b" })),
  ]), [items]);
  const [open, setOpen] = useState<number[]>([]);
  const [matched, setMatched] = useState<string[]>([]);
  const reveals = useRef<string[]>([]);
  const startedAt = useRef<number | null>(null);
  const [locked, setLocked] = useState(false);

  const reveal = (index: number) => {
    if (locked || open.includes(index) || matched.includes(deck[index]?.id)) return;
    const next = [...open, index];
    setOpen(next);
    const id = deck[index]?.id;
    if (!id) return;
    startedAt.current ??= performance.now();
    reveals.current.push(id);
    if (next.length < 2) return;
    const first = deck[next[0]]?.id;
    const second = deck[next[1]]?.id;
    setLocked(true);
    window.setTimeout(() => {
      if (first && first === second) {
        const nextMatched = [...matched, first];
        setMatched(nextMatched);
        if (nextMatched.length === items.length) void onSubmit(trace.memoryMatch(reveals.current, Math.round(performance.now() - startedAt.current!)));
      }
      setOpen([]);
      setLocked(false);
    }, first === second ? 180 : 420);
  };

  return (
    <Frame exit={ui.exit} title={ui.pairs} prompt={payload.source_variant_id ? ui.match : String(payload.prompt ?? ui.match)} onExit={onExit}>
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
        {deck.map((card, index) => {
          const visible = open.includes(index) || matched.includes(card.id);
          return (
            <button
              key={`${card.id}-${card.copy}`}
              type="button"
              data-testid={`engine-memory-card-${card.id}-${card.copy}`}
              aria-pressed={visible}
              className={`min-h-20 min-w-0 rounded-2xl border-2 p-2 text-center font-bold [overflow-wrap:anywhere] disabled:border-emerald-300 disabled:bg-emerald-50 ${visible ? "border-purple-300 bg-white text-[#2F2038]" : "border-transparent bg-gradient-to-b from-[#8536BF] to-[#67209D] text-white"}`}
              disabled={matched.includes(card.id)}
              onClick={() => reveal(index)}
            >
              {visible ? <>{card.visual ? <MemoryMatchVisual visual={card.visual} className="mx-auto block h-12 w-12 text-3xl" /> : <span className="block text-3xl">{card.emoji ?? "◆"}</span>}<span className={payload.show_labels === false ? "sr-only" : ""}>{card.label ?? card.id}</span></> : <span className="text-2xl">?</span>}
            </button>
          );
        })}
      </div>
    </Frame>
  );
}

function WordRecall({ step, onSubmit, onExit }: { step: EngineStep; onSubmit: Props["onEngineTrace"]; onExit: () => void }) {
  const ui = copy(step);
  const payload = useMemo(() => step.content?.payload ?? {}, [step.content]);
  const words = useMemo(() => stringArray(payload.words), [payload]);
  const distractors = useMemo(() => stringArray(payload.distractors), [payload]);
  const choices = useMemo(() => shuffled([...new Set([...words, ...distractors])]), [distractors, words]);
  const [phase, setPhase] = useState<"study" | "recall">("study");
  const [selected, setSelected] = useState<string[]>([]);

  const toggle = (word: string) => setSelected((current) => current.includes(word)
    ? current.filter((entry) => entry !== word)
    : [...current, word]);

  const study = payload.challenge_kind === "order" ? ui.study[2] : payload.challenge_kind === "first" ? ui.study[1] : ui.study[0];
  const recall = payload.challenge_kind === "order" ? ui.order : payload.challenge_kind === "first" ? ui.first : ui.recall;
  const prompt = !payload.source_variant_id && typeof payload.prompt === "string"
    ? payload.prompt
    : phase === "study" ? study : recall;

  return (
    <Frame exit={ui.exit} title={ui.words} prompt={prompt} onExit={onExit}>
      {phase === "study" ? (
        <>
          <div className="flex flex-wrap justify-center gap-3">
            {words.map((word, index) => <span key={`${word}-${index}`} data-testid={`engine-word-study-${index}`} className="max-w-full rounded-2xl bg-[#FFF5DF] px-4 py-3 text-lg font-bold [overflow-wrap:anywhere]">{word}</span>)}
          </div>
          <button type="button" data-testid="button-engine-word-recall" className={coachActionClass} onClick={() => setPhase("recall")}>{ui.ready}</button>
        </>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            {choices.map((word) => (
              <button key={word} type="button" data-testid={`engine-word-choice-${[...words,...distractors].indexOf(word)}`} aria-pressed={selected.includes(word)} className={`min-h-14 rounded-2xl border p-2 text-lg font-bold [overflow-wrap:anywhere] ${selected.includes(word) ? "border-vyva-purple bg-vyva-purple text-white" : "border-purple-200 bg-white text-[#2F2038]"}`} onClick={() => toggle(word)}>{word}{selected.includes(word) && (payload.challenge_kind === "order" || payload.challenge_kind === "first") && <sup> {selected.indexOf(word)+1}</sup>}</button>
            ))}
          </div>
          <button type="button" data-testid="button-engine-word-submit" className={coachActionClass} onClick={() => void onSubmit(trace.wordRecall(selected))}>{ui.finish}</button>
        </>
      )}
    </Frame>
  );
}

function SequenceMemory({ step, onSubmit, onExit }: { step: EngineStep; onSubmit: Props["onEngineTrace"]; onExit: () => void }) {
  const ui = copy(step);
  const payload = useMemo(() => step.content?.payload ?? {}, [step.content]);
  const language = step.content?.language?.split("-")[0] ?? "en";
  const guide=sequenceGuides[Object.hasOwn(sequenceGuides,language)?language as keyof typeof sequenceGuides:"en"];
  const tileList = useMemo(() => tiles(payload.tiles), [payload]);
  const sequence = useMemo(() => stringArray(payload.sequence), [payload]);
  const [phase, setPhase] = useState<"ready" | "watch" | "recall">("ready");
  const [previewIndex, setPreviewIndex] = useState(-1);
  const [taps, setTaps] = useState<string[]>([]);
  const [submitting,setSubmitting]=useState(false);
  const [failed,setFailed]=useState(false);
  const submitted=useRef(false);

  useEffect(() => {
    if (phase !== "watch") return;
    const tempo = Math.max(300, Math.min(1500, Number(payload.tempo_ms ?? payload.tempoMs ?? 800)));
    let index = 0;
    setPreviewIndex(0);
    const timer = window.setInterval(() => {
      index += 1;
      if (index >= sequence.length) {
        window.clearInterval(timer);
        setPreviewIndex(-1);
        setPhase("recall");
      } else setPreviewIndex(index);
    }, tempo);
    return () => window.clearInterval(timer);
  }, [payload, phase, sequence.length]);

  const tap = (id: string) => {
    if (phase !== "recall" || submitted.current) return;
    setTaps(previous=>previous.length<sequence.length?[...previous,id]:previous);
  };

  const finish = async () => {
    if (submitted.current || taps.length !== sequence.length || !sequence.length) return;
    submitted.current=true;
    setSubmitting(true);
    setFailed(false);
    try { await onSubmit(trace.sequenceMemory(taps)); }
    catch { submitted.current=false; setSubmitting(false); setFailed(true); }
  };
  const active = phase === "watch" ? tileList.find(tile=>tile.id===sequence[Math.max(previewIndex,0)]) : undefined;
  const readyPrompt=!payload.source_variant_id && typeof payload.prompt === "string" ? payload.prompt : `${guide.watch} ${payload.reverse===true?guide.reverse:guide.forward}`;
  const tapPrompt=payload.reverse===true?guide.tapReverse:guide.tap;
  return (
    <Frame exit={ui.exit} title={ui.sequence} prompt={phase==='ready'?readyPrompt:undefined} onExit={onExit}>
      {phase === "watch" ? <div className="space-y-3" aria-live="polite">
        <div className="flex items-center justify-between font-bold"><span>{ui.watch}</span><span>{Math.max(previewIndex+1,1)} / {sequence.length}</span></div>
        <div className="flex min-h-40 flex-col items-center justify-center gap-2 rounded-2xl border-2 border-purple-700 bg-purple-50 p-4 text-center" data-testid="engine-sequence-spotlight">
          <span className="text-6xl" aria-hidden={Boolean(active?.emoji&&active?.label)}>{active?.emoji ?? active?.label ?? active?.id}</span>
          {active?.emoji&&active.label?<span className="text-lg font-bold capitalize">{active.label}</span>:null}
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-purple-100" aria-hidden="true"><div className="h-full rounded-full bg-purple-700 transition-all" style={{width:`${Math.max(previewIndex+1,1)/Math.max(sequence.length,1)*100}%`}}/></div>
      </div> : <>
        {phase === "recall" ? <div className="space-y-2">
          <p className="sr-only">{ui.turn}</p>
          <p className="rounded-2xl bg-purple-50 p-3 text-center text-[19px] font-bold leading-snug text-vyva-purple">{tapPrompt}</p>
          <div className="sr-only" aria-live="polite"><span>{guide.selected}</span><strong>{taps.length} / {sequence.length}</strong></div>
          <div className="flex min-h-12 flex-wrap justify-center gap-2" data-testid="engine-sequence-selection">
            {Array.from({length:sequence.length},(_,index)=>{
              const tile=tileList.find(value=>value.id===taps[index]);
              return <span key={index} className="flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-purple-200 bg-purple-50 px-2 text-lg font-bold" aria-label={`${index+1}: ${tile?.label??tile?.id??''}`}>
                {tile?.emoji??tile?.label??index+1}
              </span>;
            })}
          </div>
        </div>:null}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {tileList.map((tile)=>(
            <button key={tile.id} type="button" data-testid={`engine-sequence-tile-${tile.id}`} disabled={phase!=="recall"||taps.length>=sequence.length||submitting} onClick={()=>tap(tile.id)} className="flex min-h-20 flex-col items-center justify-center gap-1 rounded-xl border-2 border-purple-200 bg-white p-2 text-center focus-visible:ring-2 focus-visible:ring-purple-700" aria-label={tile.label??tile.id}>
              <span className="text-3xl" aria-hidden={Boolean(tile.label)}>{tile.emoji??tile.label??tile.id}</span>
              {tile.emoji&&tile.label?<span className="text-sm font-semibold capitalize">{tile.label}</span>:null}
            </button>
          ))}
        </div>
        {phase === "ready" ? <button type="button" data-testid="button-engine-sequence-start" className={coachActionClass} onClick={()=>setPhase("watch")}>{ui.start}</button> : <div className="flex gap-2">
          <button type="button" data-testid="button-engine-sequence-undo" disabled={!taps.length||submitting} className="rounded-full border border-purple-200 px-4 py-3 font-bold disabled:opacity-50" onClick={()=>setTaps(previous=>previous.slice(0,-1))}>{guide.undo}</button>
          <button type="button" data-testid="button-engine-sequence-submit" disabled={submitting||taps.length!==sequence.length||!sequence.length} className="min-h-14 flex-1 rounded-full bg-vyva-purple px-4 py-3 font-bold text-white disabled:opacity-50" onClick={()=>void finish()}>{guide.submit}</button>
        </div>}
        {failed?<p role="alert" className="text-sm font-bold text-red-700">{guide.error}</p>:null}
      </>}
    </Frame>
  );
}

export default function EngineMemoryGame({ engineStep, onEngineTrace, onExit }: Props) {
  if (!engineStep.content) return <Frame title={titleFor(engineStep.activity_key)} onExit={onExit}><p>This activity has no content to play.</p></Frame>;
  if (engineStep.activity_key === "memory_match") return <MemoryMatch step={engineStep} onSubmit={onEngineTrace} onExit={onExit} />;
  if (engineStep.activity_key === "word_recall") return <WordRecall step={engineStep} onSubmit={onEngineTrace} onExit={onExit} />;
  if (engineStep.activity_key === "sequence_memory") return <SequenceMemory step={engineStep} onSubmit={onEngineTrace} onExit={onExit} />;
  return <Frame title="Brain Coach" onExit={onExit}><p>Unsupported activity.</p></Frame>;
}
