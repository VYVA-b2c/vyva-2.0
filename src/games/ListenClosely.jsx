import {revise,signature,revision} from "../../shared/listenRevision.js";
import {openJournal} from "./shared/listenJournal";
import { CoachIntro } from "./shared/CoachIntro";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Headphones, Volume2, Waves } from "lucide-react";
import { useLanguage } from "@/i18n";
import { BrainCoachActivityShell, BrainCoachLoadingState } from "@/components/brain/BrainCoachFlowShell";
import { gameData } from "./shared/gameDataApi";
import { recordCognitiveSession } from "./shared/brainCoachSessions";
import BrainGameCompletionDialog from "./shared/BrainGameCompletionDialog";
import {
  BRAIN_COACH_MAX_LEVEL,
  getBrainCoachLevelBand,
  getBrainCoachSupportiveProgressCopy,
} from "./shared/brainCoachProgression";
import { normalizeGameLanguage } from "./shared/language";
import {
  LISTEN_CLOSELY_FALLBACK_SOUNDSCAPES,
  computeListenCloselyResult,
  getDefaultListenCloselyUserState,
  getNextListenCloselyStateAfterSession,
  normalizeListenCloselySoundscape,
  selectListenCloselySoundscape,
} from "./shared/listenCloselyData";
import {
  canUseListenCloselyAudio,
  createListenCloselyAudioContext,
  playListenCloselySound,
  scheduleListenCloselySoundscape,
} from "./shared/listenCloselyAudio";
import { trace } from "./shared/engineSession";

const BRAND = {
  purple: "#6B21A8",
  gold: "#F59E0B",
  bg: "#FAF9F6",
  ink: "#2B2233",
  muted: "#62536B",
  border: "#E7D8F3",
  softPurple: "#F3E8FF",
  teal: "#0F766E",
  tealPale: "#DDF7F1",
};

function localDayBounds(date = new Date()) {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const end = new Date(start);
  end.setDate(start.getDate() + 1);
  return { start, end };
}

function soundLabel(t, sound) {
  if (!sound) return "";
  return t(`games.listenClosely.sounds.${sound}`, sound.replaceAll("_", " "));
}

function useLatestRef(value) {
  const ref = useRef(value);
  useEffect(() => {
    ref.current = value;
  }, [value]);
  return ref;
}

function numericEngineParam(value, fallback) {
  if (Number.isFinite(Number(value))) return Number(value);
  if (value && typeof value === "object" && Number.isFinite(Number(value.min))) return Number(value.min);
  return fallback;
}

function engineSoundscape(step) {
  if (!step?.content?.payload) return null;
  return normalizeListenCloselySoundscape({
    id: step.content.id,
    difficulty_tier: step.level,
    ...step.content.payload,
    duration_seconds: numericEngineParam(step.params?.duration_seconds, 18),
    response_window_ms: numericEngineParam(step.params?.response_window_ms, 1600),
  });
}

function ProgressBar({ value }) {
  return (
    <div className="h-2 overflow-hidden rounded-full bg-[#EFE7F6]" aria-hidden="true">
      <div
        className="h-full rounded-full transition-[width]"
        style={{ width: `${Math.max(0, Math.min(100, value))}%`, background: BRAND.gold }}
      />
    </div>
  );
}

function ListeningOrb({ active, hitFeedback }) {
  return (
    <div className="relative mx-auto flex aspect-square w-full max-w-[210px] sm:max-w-[280px] items-center justify-center">
      <div
        className={`absolute h-[78%] w-[78%] rounded-full border ${active ? "listen-closely-wave" : ""}`}
        style={{ borderColor: "#D8B4FE", background: "rgba(243,232,255,0.48)" }}
      />
      <div
        className={`absolute h-[58%] w-[58%] rounded-full border ${active ? "listen-closely-wave listen-closely-wave-delay" : ""}`}
        style={{ borderColor: "#FCD34D", background: "rgba(255,247,237,0.72)" }}
      />
      <div
        className="relative flex h-[46%] w-[46%] items-center justify-center rounded-full shadow-vyva-hero"
        style={{ background: hitFeedback ? BRAND.teal : BRAND.purple, color: "white" }}
      >
        {hitFeedback ? <Check size={58} strokeWidth={3} /> : <Waves size={64} strokeWidth={2.4} />}
      </div>
    </div>
  );
}

export default function ListenClosely(props) {
  return <ListenRound key={JSON.stringify([props.userId,!!props.engineStep,props.engineStep?.step_index,!!props.onEngineTrace])} {...props}/>;
}
function ListenRound({ userId, onExit, engineStep = null, onEngineTrace = null }) {
  const { language, t } = useLanguage();
  const gameLanguage = normalizeGameLanguage(language);
  const servedSoundscape = useMemo(() => engineSoundscape(engineStep), [engineStep]);
  const engineMode = engineStep != null || onEngineTrace != null;
  const invalidEngine = engineMode && (
    !servedSoundscape || !servedSoundscape.target_event_times.length ||
    typeof onEngineTrace !== "function" ||
    (servedSoundscape.mode === "count_compare" && (!servedSoundscape.second_target_event_times.length ||
      !servedSoundscape.second_target_sound_character ||
      servedSoundscape.target_sound_character === servedSoundscape.second_target_sound_character))
  );
  const candidate=!engineMode && import.meta.env.VITE_LISTEN_RECOVERY==="true";
  const atomic=candidate && Boolean(userId);
  const channel=useRef(null);
  const retry=useRef(null);
  const busy=useRef(false);
  const mounted=useRef(false);
  const [volatileOnly,setVolatileOnly]=useState(false);
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;};},[]);
  const [screen, setScreen] = useState(engineMode ? "intro" : "loading");
  const [soundscape, setSoundscape] = useState(servedSoundscape);
  const [userState, setUserState] = useState(engineMode ? getDefaultListenCloselyUserState(userId ?? "") : null);
  const [loadNote, setLoadNote] = useState("");
  const [sessionResult, setSessionResult] = useState(null);
  const [progressPct, setProgressPct] = useState(0);
  const [hitFeedback, setHitFeedback] = useState(false);
  const [saving, setSaving] = useState(false);
  const [audioWarning, setAudioWarning] = useState("");
  const [comparisonCounts, setComparisonCounts] = useState({});

  const audioContextRef = useRef(null);
  const endTimerRef = useRef(null);
  const progressTimerRef = useRef(null);
  const feedbackTimerRef = useRef(null);
  const playStartMsRef = useRef(0);
  const sessionSavedRef = useRef(false);
  const finalizingRef = useRef(false);
  const tapTimesRef = useRef([]);
  const consumedPreviewTargetsRef = useRef(new Set());
  const engineStepKey = engineMode && !invalidEngine ? `${engineStep?.step_index}:${servedSoundscape.id}` : null;
  const servedSoundscapeRef = useLatestRef(servedSoundscape);
  const soundscapeRef = useLatestRef(soundscape);
  const userStateRef = useLatestRef(userState);

  const normalizedSoundscape = useMemo(
    () => soundscape ? normalizeListenCloselySoundscape(soundscape) : null,
    [soundscape],
  );
  const isCompareMode = normalizedSoundscape?.mode === "count_compare";
  const targetLabel = soundLabel(t, normalizedSoundscape?.target_sound_character);
  const secondTargetLabel = soundLabel(t, normalizedSoundscape?.second_target_sound_character);
  const currentTier = normalizedSoundscape?.difficulty_tier ?? userState?.current_tier ?? 1;

  const stopTimers = useCallback(() => {
    if (endTimerRef.current) window.clearTimeout(endTimerRef.current);
    if (progressTimerRef.current) window.clearInterval(progressTimerRef.current);
    if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
    endTimerRef.current = null;
    progressTimerRef.current = null;
    feedbackTimerRef.current = null;
  }, []);

  const attempt = useRef(0);
  const closeAudio = useCallback(() => {
    attempt.current++;
    const context = audioContextRef.current;
    if (context) context.onstatechange = null;
    audioContextRef.current = null;
    if (context?.close) {
      context.close().catch(() => undefined);
    }
  }, []);

  const getAudioContext = useCallback(async () => {
    let context = audioContextRef.current;
    if (!context) {
      context = createListenCloselyAudioContext();
      audioContextRef.current = context;
    }
    if (!context) throw new Error("Audio unavailable");
    if (context.state === "suspended") await context.resume();
    if (context.state !== "running") throw new Error("Audio stopped");
    return context;
  }, []);

  const retryAudio = useCallback((id) => {
    if (id !== attempt.current) return;
    stopTimers();
    closeAudio();
    finalizingRef.current = true;
    setScreen("intro");
    setAudioWarning(t("games.listenClosely.retryAudio", "Sound stopped or could not start. No score was saved. Check your sound and press Start to retry."));
  }, [closeAudio, stopTimers, t]);

  const loadUserState = useCallback(async () => {
    if (!userId) return getDefaultListenCloselyUserState("");

    const { data, error } = await gameData
      .table("listen_closely_user_state")
      .select("*")
      .eq("user_id", userId)
      .maybeSingle();

    if (error) throw new Error("Unconfirmed Listen Closely progress");
    if (data && data.user_id !== userId) throw new Error("Unexpected progress owner");
    return data ?? getDefaultListenCloselyUserState(userId);
  }, [userId]);

  const loadSoundscape = useCallback(async (tier) => {
    const fallbackRows = LISTEN_CLOSELY_FALLBACK_SOUNDSCAPES.filter((row) => row.difficulty_tier === tier);
    if (!userId) return selectListenCloselySoundscape(fallbackRows, tier);

    const { start, end } = localDayBounds();
    const [todaySessions, historySessions, soundscapes] = await Promise.all([
      gameData
        .table("listen_closely_sessions")
        .select("soundscape_id")
        .eq("user_id", userId)
        .gte("played_at", start.toISOString())
        .lt("played_at", end.toISOString()),
      gameData
        .table("listen_closely_sessions")
        .select("soundscape_id,played_at")
        .eq("user_id", userId)
        .order("played_at", { ascending: false })
        .limit(500),
      gameData
        .table("listen_closely_soundscapes")
        .select("*")
        .eq("difficulty_tier", tier)
        .eq("is_active", true),
    ]);

    if (soundscapes.error) throw soundscapes.error;
    if (todaySessions.error) {
      console.warn("Listen Closely could not load today's soundscapes.", todaySessions.error);
    }
    if (historySessions.error) {
      console.warn("Listen Closely could not load soundscape history.", historySessions.error);
    }

    return selectListenCloselySoundscape(
      soundscapes.data ?? fallbackRows,
      tier,
      todaySessions.data ?? [],
      historySessions.data ?? [],
    );
  }, [userId]);

  const loadGame = useCallback(async (preferredState = null) => {
    setScreen("loading");
    setLoadNote("");
    setAudioWarning("");
    setSessionResult(null);
    setProgressPct(0);
    setHitFeedback(false);
    stopTimers();
    closeAudio();
    finalizingRef.current = false;
    sessionSavedRef.current = false;
    tapTimesRef.current = [];
    consumedPreviewTargetsRef.current = new Set();

    if(atomic){
      setVolatileOnly(false);
      try{
        const journal=await openJournal(userId);
        if(!mounted.current)return;
        channel.current=journal;
        await journal.recover();
        if(!mounted.current)return;
        preferredState=null;
      }catch{
        retry.current=()=>loadGame();
        setScreen("pending");
        return;
      }
    }
    let confirmedState = preferredState;
    try {
      const state = preferredState ?? await loadUserState();
      confirmedState = state;
      const tier = Math.max(1, Math.min(BRAIN_COACH_MAX_LEVEL, Number(state.current_tier ?? 1)));
      const selected = await loadSoundscape(tier);
      setUserState(state);
      setSoundscape(candidate ? revise(selected) : selected);
      setScreen("intro");
    } catch (error) {
      console.warn("Listen Closely could not load from the database.", error);
      if (userId && !confirmedState) {
        setScreen("unconfirmed");
        return;
      }
      const fallbackState = confirmedState ?? getDefaultListenCloselyUserState(userId ?? "");
      setUserState(fallbackState);
      const practice=selectListenCloselySoundscape(LISTEN_CLOSELY_FALLBACK_SOUNDSCAPES, fallbackState.current_tier ?? 1);
      setSoundscape(candidate ? revise(practice) : practice);
      setLoadNote(t("games.listenClosely.practiceFallback", "We will use a short practice soundscape."));
      setScreen("intro");
    }
  }, [atomic, candidate, closeAudio, loadSoundscape, loadUserState, stopTimers, t, userId]);

  useEffect(() => {
    if (!engineMode || !engineStepKey || !servedSoundscapeRef.current) return undefined;
    stopTimers();
    closeAudio();
    finalizingRef.current = false;
    sessionSavedRef.current = false;
    tapTimesRef.current = [];
    consumedPreviewTargetsRef.current = new Set();
    setComparisonCounts({});
    setUserState(getDefaultListenCloselyUserState(userId ?? ""));
    setSoundscape(servedSoundscapeRef.current);
    setScreen("intro");
    return () => {
      stopTimers();
      closeAudio();
    };
  }, [closeAudio, engineMode, engineStepKey, servedSoundscapeRef, stopTimers, userId]);

  useEffect(() => {
    if (engineMode) return undefined;
    void loadGame();
    return () => {
      stopTimers();
      closeAudio();
    };
  }, [closeAudio, engineMode, loadGame, stopTimers]);

  const saveSession = useCallback(async (result) => {
    if (!userId || sessionSavedRef.current) return null;
    sessionSavedRef.current = true;

    const payload = {
      user_id: userId,
      soundscape_id: normalizedSoundscape?.is_local_practice ? null : result.soundscape_id,
      difficulty_tier: result.difficulty_tier,
      mode: result.mode,
      target_total: result.target_total,
      hits: result.hits,
      misses: result.misses,
      false_positives: result.false_positives,
      avg_reaction_time_ms: result.avg_reaction_time_ms,
      accuracy_pct: result.accuracy_pct,
      user_comparison_choice: result.user_comparison_choice,
      comparison_correct: result.comparison_correct,
      score: result.score,
      completed: result.completed,
      abandoned: result.abandoned,
      duration_seconds: result.duration_seconds,
    };

    const saved = await gameData.table("listen_closely_sessions").insert(payload);
    if (saved.error) {
      console.warn("Listen Closely could not save the session.", saved.error);
      sessionSavedRef.current = false;
    }
    const savedSession = Array.isArray(saved.data) ? saved.data[0] : saved.data;

    if (saved.error || !savedSession?.id) throw new Error("Unconfirmed Listen Closely round");
    const report = await recordCognitiveSession({
      userId,
      activityType: "listen_closely",
      domain: "attention",
      secondaryDomain: "processing_speed",
      difficulty: result.difficulty_tier,
      difficultyScale: "tier",
      completed: result.completed,
      abandoned: result.abandoned,
      score: result.score,
      accuracyPct: result.accuracy_pct,
      speedPct: result.avg_reaction_time_ms === null
        ? null
        : Math.max(0, Math.min(100, 100 - ((result.avg_reaction_time_ms / Math.max(1, normalizedSoundscape?.response_window_ms ?? 1600)) * 100))),
      durationSeconds: result.duration_seconds,
      language: gameLanguage,
      source: "listen_closely",
      sourceTable: "listen_closely_sessions",
      sourceSessionId: savedSession?.id ?? null,
      metadata: {
        mode: result.mode,
        targetSound: normalizedSoundscape?.target_sound_character,
        secondTargetSound: normalizedSoundscape?.second_target_sound_character,
        falsePositives: result.false_positives,
        comparisonChoice: result.user_comparison_choice,
      },
    });

    if (!report?.persisted) throw new Error("Unconfirmed Listen Closely report");
    return savedSession;
  }, [gameLanguage, normalizedSoundscape?.is_local_practice, normalizedSoundscape?.response_window_ms, normalizedSoundscape?.second_target_sound_character, normalizedSoundscape?.target_sound_character, userId]);

  const updateUserState = useCallback(async (result) => {
    if (!userId) {
      const next = getNextListenCloselyStateAfterSession(userStateRef.current, result);
      setUserState(next);
      return next;
    }

    const latestState = await loadUserState();
    if (Number(latestState.current_tier) !== Number(result.difficulty_tier) ||
        Number(latestState.total_sessions) < Number(userStateRef.current?.total_sessions ?? 0)) {
      throw new Error("Listen Closely progress changed");
    }
    const next = getNextListenCloselyStateAfterSession(latestState, result);
    const saved = await gameData
      .table("listen_closely_user_state")
      .upsert(next, { onConflict: "user_id" })
      .select("*")
      .single();

    if (saved.data) {
      setUserState(saved.data);
      return saved.data;
    }
    if (saved.error) {
      console.warn("Listen Closely could not save progress state.", saved.error);
    }
    throw new Error("Unconfirmed Listen Closely progress update");
  }, [loadUserState, userId, userStateRef]);

  const finishSession = useCallback(async (abandoned = false, comparisonChoice = null) => {
    if (finalizingRef.current) return null;
    const currentSoundscape = soundscapeRef.current;
    if (!currentSoundscape) return null;
    finalizingRef.current = true;
    stopTimers();
    closeAudio();
    setSaving(true);

    if (engineMode) {
      if (abandoned) {
        setSaving(false);
        return null;
      }
      const raw = normalizeListenCloselySoundscape(currentSoundscape).mode === "count_compare"
        ? trace.listenClosely({ counts: comparisonCounts })
        : trace.listenClosely({ tapsMs: tapTimesRef.current });
      const submitted = onEngineTrace(raw);
      if (submitted && typeof submitted.then === "function") await submitted;
      setSaving(false);
      return raw;
    }

    const result = computeListenCloselyResult({
      soundscape: currentSoundscape,
      tapTimesMs: tapTimesRef.current,
      comparisonChoice,
      durationSeconds: currentSoundscape.duration_seconds,
      abandoned,
    });

    if(atomic){
      const record={attempt:crypto.randomUUID(),played:new Date().toISOString(),offset:new Date().getTimezoneOffset(),
        language:gameLanguage,item:currentSoundscape.id,tier:currentSoundscape.difficulty_tier,
        revision,signature:signature(currentSoundscape),taps:[...tapTimesRef.current],choice:comparisonChoice,abandoned};
      const submit=async()=>{
        if(busy.current)return null;
        busy.current=true;
        setSaving(true);
        try{
          const state=await channel.current.commit(record);
          if(!mounted.current)return null;
          retry.current=null;
          if(!abandoned){
            setUserState(state);
            setSessionResult({...result,userState:state});
            setScreen("result");
          }
          return result;
        }catch(error){
          setVolatileOnly(Boolean(error.volatileOnly));
          retry.current=async()=>{if(await submit() && abandoned)onExit?.();};
          setScreen("pending");
          return null;
        }finally{busy.current=false;setSaving(false);}
      };
      return submit();
    }
    let nextState;
    try {
      await saveSession(result);
      nextState = !abandoned ? await updateUserState(result) : userStateRef.current;
    } catch {
      setSaving(false);
      if (!abandoned) setScreen("unconfirmed");
      return null;
    }
    const resultWithState = { ...result, userState: nextState };
    setSessionResult(resultWithState);
    setSaving(false);
    if (!abandoned) setScreen("result");
    return resultWithState;
  }, [atomic, onExit, gameLanguage, closeAudio, comparisonCounts, engineMode, onEngineTrace, saveSession, soundscapeRef, stopTimers, updateUserState, userStateRef]);

  const playSoundSample = useCallback(async (soundCharacter) => {
    const id = ++attempt.current;
    try {
      const context = await getAudioContext();
      if (id === attempt.current && soundCharacter) {
        playListenCloselySound(context, soundCharacter, context.currentTime + 0.04, { volume: 0.28 });
      }
    } catch {
      retryAudio(id);
    }
  }, [getAudioContext, retryAudio]);

  const startSession = useCallback(async () => {
    if (!normalizedSoundscape) return;
    stopTimers();
    closeAudio();
    const id = attempt.current;
    const delayMs = 650;
    let context;
    let startAt;
    const active = () => {
      if (id !== attempt.current) return false;
      if (context.state === "running") return true;
      retryAudio(id);
      return false;
    };
    const timeout = window.setTimeout(() => retryAudio(id), 5000);
    try {
      context = await getAudioContext();
      if (!active()) return;
      context.onstatechange = active;
      startAt = context.currentTime + delayMs / 1000;
      if (!scheduleListenCloselySoundscape(context, normalizedSoundscape, startAt)) {
        return retryAudio(id);
      }
      if (!active()) return;
    } catch {
      return retryAudio(id);
    } finally {
      window.clearTimeout(timeout);
    }
    setAudioWarning("");
    finalizingRef.current = false;
    sessionSavedRef.current = false;
    tapTimesRef.current = [];
    consumedPreviewTargetsRef.current = new Set();
    setComparisonCounts({});
    setHitFeedback(false);
    setProgressPct(0);
    setScreen("playing");

    playStartMsRef.current = performance.now() + delayMs;
    progressTimerRef.current = window.setInterval(() => {
      if (!active()) return;
      const elapsed = Math.max(0, performance.now() - playStartMsRef.current);
      setProgressPct(Math.min(100, (elapsed / (normalizedSoundscape.duration_seconds * 1000)) * 100));
    }, 200);

    endTimerRef.current = window.setTimeout(() => {
      if (!active()) return;
      if (context.currentTime < startAt + Number(normalizedSoundscape.duration_seconds)) return retryAudio(id);
      setProgressPct(100);
      if (normalizedSoundscape.mode === "count_compare") {
        stopTimers();
        closeAudio();
        setScreen("compare");
      } else {
        void finishSession(false);
      }
    }, (normalizedSoundscape.duration_seconds * 1000) + delayMs + 250);
  }, [retryAudio, closeAudio, finishSession, getAudioContext, normalizedSoundscape, stopTimers]);

  const handleTapTarget = useCallback(() => {
    const current = soundscapeRef.current ? normalizeListenCloselySoundscape(soundscapeRef.current) : null;
    if (!current || current.mode === "count_compare") return;

    const tapTime = Math.max(0, performance.now() - playStartMsRef.current);
    tapTimesRef.current.push(tapTime);
    const targetIndex = current.target_event_times.findIndex((targetTime, index) => (
      !consumedPreviewTargetsRef.current.has(index) &&
      tapTime >= targetTime &&
      tapTime <= targetTime + current.response_window_ms
    ));

    if (targetIndex >= 0) {
      consumedPreviewTargetsRef.current.add(targetIndex);
      setHitFeedback(true);
      if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = window.setTimeout(() => setHitFeedback(false), 650);
    }
  }, [soundscapeRef]);

  const handleComparisonChoice = useCallback((choice) => {
    void finishSession(false, choice);
  }, [finishSession]);

  const handleEngineCountsSubmit = useCallback(() => {
    void finishSession(false);
  }, [finishSession]);

  const handleExit = useCallback(() => {
    if (engineMode) {
      stopTimers();
      closeAudio();
      onExit?.();
      return;
    }
    if (screen === "playing") {
      if (atomic) void finishSession(true).then(saved=>{if(saved)onExit?.();});
      else void finishSession(true).finally(() => onExit?.());
      return;
    }
    onExit?.();
    stopTimers();
    closeAudio();
  }, [atomic, closeAudio, engineMode, finishSession, onExit, screen, stopTimers]);

  const resultState = sessionResult?.userState ?? userState ?? getDefaultListenCloselyUserState(userId ?? "");
  const resultIsGood = Number(sessionResult?.score ?? 0) >= 650;
  const introInstruction = normalizedSoundscape?.mode === "oddball"
    ? t("games.listenClosely.tapSpecialShort", "Tap only for this sound.")
    : t("games.listenClosely.tapTargetShort", "Tap when you hear it.");
  const compareInstruction = t(
    engineMode ? "games.listenClosely.instructionCountCompare" : "games.listenClosely.instructionCompare",
    engineMode
      ? "Count how often you hear each sound."
      : "Choose the sound you hear most often.",
  );
  const samples = [[targetLabel, normalizedSoundscape?.target_sound_character]];
  if (isCompareMode) samples.push([secondTargetLabel, normalizedSoundscape?.second_target_sound_character]);

  if(screen==="pending"){
    return <section role="alert" className="p-6 text-center">
      <p>{volatileOnly ? t("games.listenClosely.keepOpen","Keep this tab open. Your round is only in memory. Try saving again.")
        : t("games.listenClosely.pending","We couldn’t confirm your progress. Try again on this device.")}</p>
      <button className="p-4" disabled={saving} onClick={()=>retry.current?.()}>{t("games.listenClosely.retry","Try again")}</button>
      <button className="p-4" disabled={saving} onClick={onExit}>{t("common.back","Back")}</button>
    </section>;
  }
  if (invalidEngine || screen === "unconfirmed") {
    return <section role="alert" className="p-6 text-center">
      <p>{invalidEngine
        ? t("games.listenClosely.unavailable", "This round is unavailable.")
        : t("games.listenClosely.unconfirmed", "We couldn’t confirm your progress. Check your history before playing again.")}</p>
      <button className="p-4" onClick={handleExit}>{t("common.back", "Back")}</button>
    </section>;
  }
  if (screen === "loading") {
    return (
      <BrainCoachLoadingState
        title={t("games.listenClosely.title", "Listen Closely")}
        backLabel={t("common.back", "Back")}
        onBack={handleExit}
        showHeader={false}
        label={t("games.listenClosely.preparing", "Preparing the sounds...")}
        testId="listen-closely-flow-shell"
        presentationId="brain_coach.activity_session.sharpen_senses.listen_closely.loading.touch"
        sceneId="brain_coach.activity_session.sharpen_senses.listen_closely"
      />
    );
  }

  if (!normalizedSoundscape) return null;

  if (screen === "intro") {
    return (
      <BrainCoachActivityShell
        title={t("games.listenClosely.title", "Listen Closely")}
        backLabel={t("common.back", "Back")}
        onBack={handleExit}
        testId="listen-closely-flow-shell"
        presentationId="brain_coach.activity_session.sharpen_senses.listen_closely.intro.touch"
        sceneId="brain_coach.activity_session.sharpen_senses.listen_closely"
        sceneKind="intro"
        sceneLayout="instruction_panel"
      >
        <CoachIntro
          level={currentTier}
          action={t("games.listenClosely.start", "Start")}
          onStart={() => void startSession()}
          startTestId="button-listen-closely-start"
          notice={loadNote ? t("games.listenClosely.practiceLabel", "Practice round") : undefined}
        >
          <p className="text-center text-[17px] font-semibold text-[#5B4A61]">
            {t("games.listenClosely.previewTarget", "Tap to hear a sample.")}
          </p>
          {samples.map(([label, soundCharacter]) => (
            <button
              type="button"
              key={soundCharacter}
              onClick={() => void playSoundSample(soundCharacter)}
              disabled={!canUseListenCloselyAudio()}
              className="flex min-h-[68px] w-full items-center gap-3 rounded-[20px] bg-[#F3E8FF] p-3 text-left text-[20px] font-extrabold leading-tight text-[#6B21A8] disabled:opacity-60"
            >
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-white"><Volume2 aria-hidden="true" size={26} /></span>
              {label}
            </button>
          ))}
          <p className="text-balance text-center text-[19px] font-bold leading-snug">{isCompareMode ? compareInstruction : introInstruction}</p>
          {audioWarning && <p role="status" className="text-center font-semibold text-[#92400E]">{audioWarning}</p>}
        </CoachIntro>
      </BrainCoachActivityShell>
    );
  }


  if (screen === "playing") {
    return (
      <BrainCoachActivityShell
        title={t("games.listenClosely.title", "Listen Closely")}
        backLabel={t("common.exit", "Exit")}
        onBack={handleExit}
        testId="listen-closely-flow-shell"
        presentationId="brain_coach.activity_session.sharpen_senses.listen_closely.playing.touch"
        sceneId="brain_coach.activity_session.sharpen_senses.listen_closely"
        sceneKind="playing"
        sceneLayout="audio_focus"
        contentClassName="sm:mt-4"
      >
        <div className="mx-auto w-full max-w-[500px] rounded-[26px] border bg-white p-4 text-center text-[#2B2233] shadow-vyva-card sm:p-6" style={{ borderColor: BRAND.border }}>
          <ProgressBar value={progressPct} />
          <h1 className="mt-4 text-balance font-display text-[22px] font-semibold leading-tight">
            {isCompareMode ? compareInstruction : t("games.listenClosely.tapWhenHeard", "Tap when you hear it.")}
          </h1>
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            {samples.map(([label, sound]) => (
              <span key={sound} className="inline-flex items-center gap-2 rounded-2xl bg-[#F3E8FF] px-3 py-2 text-[18px] font-bold text-[#6B21A8]">
                <Volume2 size={20} aria-hidden="true" />{label}
              </span>
            ))}
          </div>
          <section>
            <ListeningOrb active hitFeedback={hitFeedback} />
            {!isCompareMode && (
              <button
                type="button"
                onClick={handleTapTarget}
                className="mt-2 flex min-h-[64px] w-full items-center justify-center rounded-full px-5 text-[22px] font-extrabold text-white shadow-vyva-card active:scale-[0.99]"
                style={{ background: hitFeedback ? BRAND.teal : BRAND.purple }}
              >
                {hitFeedback ? t("games.listenClosely.heard", "Heard it") : t("games.listenClosely.tapButton", "I heard it")}
              </button>
            )}
          </section>
        </div>

        <style>{`
          .listen-closely-wave {
            animation: listen-closely-pulse 2.2s ease-in-out infinite;
          }
          .listen-closely-wave-delay {
            animation-delay: 0.55s;
          }
          @keyframes listen-closely-pulse {
            0%, 100% { transform: scale(0.92); opacity: 0.7; }
            50% { transform: scale(1.04); opacity: 1; }
          }
          @media (prefers-reduced-motion: reduce) {
            .listen-closely-wave {
              animation: none;
            }
          }
        `}</style>
      </BrainCoachActivityShell>
    );
  }

  if (screen === "compare") {
    return (
      <BrainCoachActivityShell
        title={t("games.listenClosely.title", "Listen Closely")}
        backLabel={t("common.exit", "Exit")}
        onBack={handleExit}
        testId="listen-closely-flow-shell"
        presentationId="brain_coach.activity_session.sharpen_senses.listen_closely.compare.touch"
        sceneId="brain_coach.activity_session.sharpen_senses.listen_closely"
        sceneKind="decision"
        sceneLayout="choice_panel"
        contentClassName="items-center justify-center"
      >
        <section className="w-full max-w-[500px] rounded-[26px] border bg-white p-4 text-center text-[#2B2233] shadow-vyva-card" style={{ borderColor: BRAND.border }}>
          <div className="mx-auto flex size-14 items-center justify-center rounded-[26px]" style={{ background: BRAND.tealPale, color: BRAND.teal }}>
            <Headphones size={30} />
          </div>
          <h1 className="mt-3 text-balance font-display text-[23px] font-bold leading-tight">
            {engineMode
              ? t("games.listenClosely.howManyEach", "How many of each sound did you hear?")
              : t("games.listenClosely.whichMore", "Which sound happened more?")}
          </h1>
          <div className="mt-4 grid gap-3">
            {[normalizedSoundscape.target_sound_character, normalizedSoundscape.second_target_sound_character].map((sound) => (
              engineMode ? (
                <label key={sound} className="flex items-center justify-between gap-2 rounded-[18px] bg-[#F7F0FF] p-3 text-left" style={{ borderColor: BRAND.border }}>
                  <span className="block text-[22px] font-black" style={{ color: BRAND.purple }}>{soundLabel(t, sound)}</span>
                  <span className="sr-only" style={{ color: BRAND.muted }}>
                    {t("games.listenClosely.howMany", "How many did you hear?")}
                  </span>
                  <input
                    type="number"
                    min="0"
                    max="99"
                    inputMode="numeric"
                    value={comparisonCounts[sound] ?? 0}
                    onChange={(event) => setComparisonCounts((current) => ({
                      ...current,
                      [sound]: Math.max(0, Math.min(99, Number(event.target.value) || 0)),
                    }))}
                    data-testid={`listen-count-${sound}`}
                    className="min-h-14 w-20 shrink-0 rounded-[14px] border bg-white px-2 text-center text-[24px] font-black"
                    style={{ borderColor: BRAND.border, color: BRAND.ink }}
                  />
                </label>
              ) : (
                <button
                  key={sound}
                  type="button"
                  onClick={() => handleComparisonChoice(sound)}
                  disabled={saving}
                  className="min-h-[64px] rounded-[20px] border bg-[#F7F0FF] px-4 text-[21px] font-black shadow-sm transition-transform active:scale-[0.99]"
                  style={{ borderColor: BRAND.border, color: BRAND.purple }}
                >
                  {soundLabel(t, sound)}
                </button>
              )
            ))}
          </div>
          {engineMode && (
            <button
              type="button"
              onClick={handleEngineCountsSubmit}
              disabled={saving}
              data-testid="button-listen-counts-submit"
              className="mt-5 min-h-[64px] w-full rounded-full px-6 text-[20px] font-extrabold text-white disabled:opacity-60"
              style={{ background: BRAND.purple }}
            >
              {t("common.continue", "Continue")}
            </button>
          )}
        </section>
      </BrainCoachActivityShell>
    );
  }

  const score = sessionResult?.score ?? 0;
  const accuracy = Math.round(sessionResult?.accuracy_pct ?? 0);
  const progress = Math.max(0, Math.min(100, ((resultState.consecutive_wins ?? 0) / 3) * 100));
  const completedTier = Number(sessionResult?.difficulty_tier ?? resultState.current_tier ?? 1);
  const resultTier = Number(resultState.current_tier ?? completedTier);
  const resultBand = getBrainCoachLevelBand(resultTier);
  const levelUnlocked = resultTier > completedTier;
  const nextTier = Math.min(BRAIN_COACH_MAX_LEVEL, resultTier + 1);
  const winsRemaining = Math.max(0, 3 - Number(resultState.consecutive_wins ?? 0));
  const progressHint = levelUnlocked
    ? t("games.listenClosely.levelReady", "Level {level} is ready.", { level: `${resultTier} - ${resultBand.label}` })
    : resultIsGood
      ? t("games.listenClosely.levelProgressHint", "{n} more good rounds to unlock Level {level}.", { n: winsRemaining, level: nextTier })
      : getBrainCoachSupportiveProgressCopy({ advanced: false, level: completedTier });
  const continueLabel = levelUnlocked
    ? t("games.listenClosely.startLevel", "Start Level {level}", { level: resultTier })
    : t("games.listenClosely.nextRound", "Next round");

  return (
    <BrainCoachActivityShell
      title={t("games.listenClosely.title", "Listen Closely")}
      showHeader={false}
      testId="listen-closely-flow-shell"
      presentationId="brain_coach.activity_session.sharpen_senses.listen_closely.result.touch"
      sceneId="brain_coach.activity_session.sharpen_senses.listen_closely"
      sceneKind="completion"
      sceneLayout="modal_actions"
      state="complete"
    >
      <div className="mx-auto flex w-full max-w-[760px] flex-col gap-5">
        <BrainGameCompletionDialog
          gameName={t("games.listenClosely.title", "Listen Closely")}
          title={
            resultIsGood
              ? t("games.listenClosely.resultGood", "Good listening.")
              : t("games.listenClosely.resultTry", "Nice practice. Listening gets easier with time.")
          }
          summary={progressHint}
          metrics={[
            { label: t("games.listenClosely.accuracy", "Accuracy"), value: `${accuracy}%` },
            { label: t("games.listenClosely.score", "Score"), value: score },
            { label: t("games.listenClosely.heardCount", "Heard"), value: `${sessionResult?.hits ?? 0}/${sessionResult?.target_total ?? 0}` },
            { label: t("games.listenClosely.streak", "Streak"), value: `${resultState.streak_days ?? 0}` },
          ]}
          details={
            <div className="rounded-[20px] border border-[#EADFF8] bg-[#FFFCF7] px-4 py-4 text-left">
              <div className="flex items-center justify-between gap-3 text-[15px] font-black text-vyva-text-1">
                <span>{t("games.listenClosely.progress", "Level progress")}</span>
                <span className="text-vyva-purple">{resultState.consecutive_wins ?? 0}/3</span>
              </div>
              <div className="mt-3">
                <ProgressBar value={progress} />
              </div>
              <p className="mt-2 text-[14px] font-bold text-vyva-text-2">
                {t("games.listenClosely.currentLevel", "Current level")}: {resultTier} - {resultBand.label}
              </p>
            </div>
          }
          continueLabel={continueLabel}
          anotherLabel={t("games.listenClosely.finish", "Finish")}
          onContinue={() => void loadGame(resultState)}
          onAnother={handleExit}
          onClose={handleExit}
          closeLabel={t("common.close", "Close")}
          disabled={saving}
        />
      </div>
    </BrainCoachActivityShell>
  );
}
