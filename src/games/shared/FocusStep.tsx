import { useEffect, useRef, useState } from "react";
import { useLanguage } from "@/i18n";
import { trace, type EngineStep } from "./engineSession";
import { createListenCloselyAudioContext, playListenCloselySound, scheduleListenCloselySoundscape } from "./listenCloselyAudio";
import { LISTEN_CLOSELY_SOUNDS } from "./listenCloselyData";

type Props = {engineStep: EngineStep; onEngineTrace: (raw: unknown) => void | Promise<void>; onExit: () => void};

export default function FocusStep({engineStep, onEngineTrace, onExit}: Props) {
  const {t} = useLanguage();
  const p = engineStep.content?.payload ?? {};
  const dual = engineStep.activity_key === "dual_task_walk";
  const count = !dual && p.mode === "count_compare";
  const symbols = Array.isArray(p.symbol_stream) ? p.symbol_stream : [];
  const sounds = [String(p.target_sound_character)];
  if (count) sounds.push(String(p.second_target_sound_character));
  const size = dual ? Number(p.answer_count) : sounds.length;
  const seconds = engineStep.params?.duration_seconds as {max?:number} | undefined;
  const duration = Number(dual ? engineStep.params?.round_duration_ms : Number(seconds?.max)*1000);
  const [phase,setPhase] = useState<"ready"|"starting"|"play"|"answer"|"done"|"error">("ready");
  const [index,setIndex] = useState(0);
  const answers = useRef<string[]>([]);
  const taps = useRef<number[]>([]);
  const audio = useRef<AudioContext | null>(null);
  const origin = useRef(0);
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const sent = useRef(false);
  const stop = () => {
    clearInterval(timer.current);
    const ctx = audio.current;
    audio.current = null;
    if (ctx && ctx.state !== "closed") void ctx.close();
  };
  useEffect(() => stop, []);
  const exit = () => { stop(); onExit(); };
  const submit = (raw: unknown) => {
    if (sent.current) return;
    sent.current = true;
    stop();
    setPhase("done");
    void onEngineTrace(raw);
  };
  const valid = Number.isFinite(duration) && duration > 0 && (dual
    ? Number.isInteger(size) && size > 0 && size <= 30 && symbols.length > 0 && Number.isInteger(p.start_number)
    : ["count_compare","oddball","find_it"].includes(String(p.mode))
      && sounds.every(s => LISTEN_CLOSELY_SOUNDS.includes(s))
      && Array.isArray(p.target_event_times) && p.target_event_times.length > 0
      && (!count || (Array.isArray(p.second_target_event_times) && p.second_target_event_times.length > 0)));
  const fail = () => { stop(); setPhase("error"); };
  async function begin() {
    setPhase("starting");
    try {
      if (!dual) {
        stop();
        const ctx: AudioContext = createListenCloselyAudioContext();
        if (!ctx) return fail();
        audio.current = ctx;
        await ctx.resume();
        if (ctx !== audio.current) return;
        origin.current = ctx.currentTime;
        scheduleListenCloselySoundscape(ctx, {...p, duration_seconds: duration/1000}, origin.current);
      } else origin.current = performance.now();
      setPhase("play");
      timer.current = setInterval(() => {
        const elapsed = dual ? performance.now()-origin.current :
          ((audio.current?.currentTime ?? origin.current)-origin.current)*1000;
        if (elapsed < duration) {
          if (dual) setIndex(Math.floor(elapsed * symbols.length / duration));
          return;
        }
        stop();
        if (count) setPhase("answer");
        else if (dual) submit(trace.dualTaskWalk(Array.from({length:size}, (_,i) =>
          answers.current[i] ? Number(answers.current[i]) : null), taps.current));
        else submit(trace.listenClosely({tapsMs:taps.current}));
      }, 50);
    } catch { fail(); }
  }
  const fields = (dual ? Array.from({length:valid ? size : 0}, (_,i)=>String(i+1)) : sounds).map((label,i) =>
    <label key={label} className="block p-2">{label}
      <input type="number" min={0} required inputMode="numeric" className="ml-3 w-24 rounded border p-2"
        onChange={event => { answers.current[i] = event.target.value; }} />
    </label>);
  return <section className="mx-auto max-w-xl space-y-4 rounded-xl bg-white p-6 text-lg">
    <button onClick={exit} className="underline">{t("brainCoach.runner.back","Go back")}</button>
    {!valid || phase==="error" ? <p role="alert">{t("brainCoach.runner.notReady","Activity unavailable")}</p> :
    phase==="ready" ? <>
      <p>{dual ? t("brainCoach.focus.serial","Subtract seven repeatedly. Enter each answer and tap Repeat when two consecutive symbols match.")
        : count ? t("brainCoach.focus.count","Count each target sound separately.")
        : t("brainCoach.focus.tap","Tap each time you hear the target sound.")}</p>
      {!dual && sounds.map(sound => <button key={sound} className="rounded border p-3" onClick={async ()=>{
        try {
          const ctx: AudioContext = audio.current ?? createListenCloselyAudioContext();
          audio.current = ctx;
          await ctx.resume();
          if (audio.current===ctx) playListenCloselySound(ctx,sound);
        } catch { fail(); }
      }}>{t("brainCoach.focus.preview","Preview")} {sound}</button>)}
      <button className="rounded bg-purple-800 p-4 text-white" onClick={begin}>{t("brainCoach.focus.begin","Start")}</button>
    </> : phase==="play" ? <>
      {dual && <><strong>{String(p.start_number)}</strong><div className="sticky top-0 bg-white text-4xl" data-testid="focus-symbol"><span key={index} className="inline-block" style={{animation:"focusFlash 160ms ease-out"}}>{String(symbols[index])}</span>
        <small className="ml-4 text-base" data-testid="focus-position">{index+1} / {symbols.length}</small>
        <style>{"@keyframes focusFlash{from{opacity:0}to{opacity:1}}"}</style></div></>}
      {!count && <button className="sticky top-12 rounded bg-purple-800 p-4 text-white" onClick={()=>{
        taps.current.push(dual ? index : Math.round(((audio.current?.currentTime ?? origin.current)-origin.current)*1000));
      }}>{dual ? t("brainCoach.focus.repeat","Repeat") : t("brainCoach.focus.heard","Heard it")}</button>}
      {dual ? fields : <p>{sounds.join(" / ")}</p>}
    </> : phase==="answer" ? <form onSubmit={event=>{
      event.preventDefault();
      submit(trace.listenClosely({counts:Object.fromEntries(sounds.map((s,i)=>[s,Number(answers.current[i])]))}));
    }}>{fields}<button type="submit">{t("brainCoach.focus.send","Submit")}</button></form> : <p role="status">…</p>}
  </section>;
}
