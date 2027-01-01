import { CoachIntro, CoachCue } from "./shared/CoachIntro";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BrainCircuit, Check, CircleHelp, MessageCircle, PartyPopper, RefreshCw, Sparkles } from "lucide-react";
import { useLanguage } from "@/i18n";
import { BrainCoachActivityShell, BrainCoachLoadingState } from "@/components/brain/BrainCoachFlowShell";
import { apiFetch } from "@/lib/queryClient";
import PrivateInput, { ConsentChoice, reviewed, useWellbeingCopy } from "./Wellbeing";
import BrainGameCompletionDialog from "./shared/BrainGameCompletionDialog";
import { normalizeGameLanguage } from "./shared/language";

const BRAND = {
  purple: "#6B21A8",
  gold: "#F59E0B",
  bg: "#FAF9F6",
  ink: "#2B2233",
  muted: "#5B4A61",
  border: "#E7D8F3",
  softPurple: "#F3E8FF",
  teal: "#0F766E",
  tealPale: "#DDF7F1",
};

const DEFAULT_STREAK_STATE = {
  total_sessions: 0,
  streak_days: 0,
  last_streak_date: null,
  last_played_at: null,
};

function todayKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function addDays(date, days) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function chooseRandom(items, random = Math.random) {
  if (!items.length) return null;
  return items[Math.floor(random() * items.length)];
}

export function getDefaultCuriousMindsUserState(userId) {
  return {
    user_id: userId,
    ...DEFAULT_STREAK_STATE,
    updated_at: new Date().toISOString(),
  };
}

export function pickCuriousMindsContent(rows, todaySessions = [], historySessions = [], fieldName, random = Math.random) {
  const usedToday = new Set(todaySessions.map((session) => session[fieldName]).filter(Boolean));
  const unusedToday = rows.filter((row) => row?.id && !usedToday.has(row.id));
  if (unusedToday.length > 0) return chooseRandom(unusedToday, random);

  const lastPlayed = new Map();
  historySessions.forEach((session) => {
    const contentId = session[fieldName];
    if (!contentId || !session.played_at || lastPlayed.has(contentId)) return;
    lastPlayed.set(contentId, session.played_at);
  });

  return [...rows].sort((a, b) => {
    const aPlayed = lastPlayed.get(a.id) ?? "";
    const bPlayed = lastPlayed.get(b.id) ?? "";
    return aPlayed.localeCompare(bPlayed);
  })[0] ?? null;
}

export function getNextCuriousMindsStateAfterSession(previousState, now = new Date()) {
  const previous = previousState ?? DEFAULT_STREAK_STATE;
  const today = todayKey(now);
  const yesterday = todayKey(addDays(now, -1));
  const lastStreakDate = previous.last_streak_date;
  const streakDays =
    lastStreakDate === today
      ? Math.max(1, Number(previous.streak_days ?? 1))
      : lastStreakDate === yesterday
        ? Number(previous.streak_days ?? 0) + 1
        : 1;

  return {
    ...previous,
    total_sessions: Number(previous.total_sessions ?? 0) + 1,
    last_played_at: now.toISOString(),
    streak_days: streakDays,
    last_streak_date: today,
    updated_at: now.toISOString(),
  };
}

function useLatestRef(value) {
  const ref = useRef(value);
  useEffect(() => {
    ref.current = value;
  }, [value]);
  return ref;
}

export default function CuriousMinds({
  userId, participation = null,
  onExit,
  previewData = null,
  assessmentPractice = null,
  onAssessmentPracticeComplete = null,
  onAssessmentPracticeReturn = null,
}) {
  const { language, t } = useLanguage();
  const gameLanguage = normalizeGameLanguage(language);
  const [screen, setScreen] = useState("loading");
  const [hookRevealed, setHookRevealed] = useState(false);
  const [hook, setHook] = useState(null);
  const [prompt, setPrompt] = useState(null);
  const copy = useWellbeingCopy();
  const [consent, setConsent] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [saveWarning, setSaveWarning] = useState("");
  const [saving, setSaving] = useState(false);
  const [tutorialSeen, setTutorialSeen] = useState(false);
  const [tutorialReturnScreen, setTutorialReturnScreen] = useState("hook");

  const [hookGuessText, setHookGuessText] = useState("");
  const [ideas, setIdeas] = useState([]);
  const [ideaText, setIdeaText] = useState("");
  const [lastEncouragement, setLastEncouragement] = useState("");
  const [callbackRevealed, setCallbackRevealed] = useState(false);
  const [callbackText, setCallbackText] = useState("");
  const [callbackAttempted, setCallbackAttempted] = useState(false);

  const sessionStartRef = useRef(Date.now());
  const sessionSavedRef = useRef(false);
  const screenRef = useLatestRef(screen);

  const encouragements = useMemo(() => [
    t("games.curiousMinds.encouragements.one", "Nice idea!"),
    t("games.curiousMinds.encouragements.two", "Interesting"),
    t("games.curiousMinds.encouragements.three", "I like that"),
    t("games.curiousMinds.encouragements.four", "How original!"),
    t("games.curiousMinds.encouragements.five", "Ah, I had not thought of that"),
  ], [t]);

  const loadGame = useCallback(async () => {
    setConsent(false);
    setScreen("loading");
    setLoadError("");
    setSaveWarning("");
    setHookGuessText("");
    setHookRevealed(false);
    setIdeas([]);
    setIdeaText("");
    setLastEncouragement("");
    setCallbackText("");
    setCallbackAttempted(false);
    setCallbackRevealed(false);
    setTutorialReturnScreen("hook");
    sessionSavedRef.current = false;
    sessionStartRef.current = Date.now();
    try {
      let payload = previewData;
      if (!payload) {
        if (!userId) throw new Error();
        const response = await apiFetch(`/api/games/curious-minds/content?language=${gameLanguage}`);
        if (response.status === 404) {
          setLoadError(copy.unavailable);
          setScreen("error");
          return;
        }
        if (!response.ok) throw new Error();
        payload = await response.json();
        if (!reviewed(payload?.hook, gameLanguage, ["fact_prompt", "fact_answer"]) ||
            !reviewed(payload?.prompt, gameLanguage, ["prompt_text"])) throw new Error();
      }
      setHook(payload.hook);
      setPrompt(payload.prompt);
      setScreen("tutorial");
    } catch {
      setLoadError(copy.retry);
      setScreen("error");
    }
  }, [gameLanguage, previewData, userId, copy.retry, copy.unavailable]);

  useEffect(() => { void loadGame(); }, [loadGame]);

  const handleHookSubmit = (text, method) => {
    setHookGuessText(text);
    setHookRevealed(true);
  };

  const handleHookSkip = () => {
    setHookGuessText("");
    setHookRevealed(true);
  };

  const handleIdeaSubmit = (text, method) => {
    setIdeas((current) => [...current, { text, input_method: method }]);
    setIdeaText("");
    setLastEncouragement(chooseRandom(encouragements) ?? encouragements[0]);
  };

  const handleCallbackSubmit = (text, method) => {
    setCallbackText(text);
    setCallbackAttempted(true);
    setCallbackRevealed(true);
  };

  const handleCallbackSkip = () => {
    setCallbackText("");
    setCallbackAttempted(false);
    setCallbackRevealed(true);
  };

  const completeSession = async () => {
    if (sessionSavedRef.current) return;
    sessionSavedRef.current = true;
    setSaving(true);
    setSaveWarning("");
    try {
      if (!consent) {
        if (participation) onExit?.();
        return;
      }
      if (participation) participation();
      else if (!previewData && userId) {
        const response = await apiFetch("/api/games/curious-minds/sessions", {
          method: "POST",
          body: JSON.stringify({
            consent: true, clientResultId: crypto.randomUUID(),
            completed: true, language: gameLanguage,
            durationSeconds: Math.round((Date.now() - sessionStartRef.current) / 1000),
          }),
        });
        if (!response.ok || (await response.json())?.participated !== true) throw new Error();
      }

    } catch {
      setSaveWarning(copy.unconfirmed);
    } finally {
      setSaving(false);
      setScreen("close");
      if (consent) onAssessmentPracticeComplete?.({ practiceTitle: assessmentPractice?.practiceTitle });
    }
  };

  const exitGame = () => onExit?.();

  const markTutorialSeen = () => {
    setTutorialSeen(true);
  };

  const openInstructions = () => {
    setTutorialReturnScreen(screenRef.current === "tutorial" ? "hook" : screenRef.current || "hook");
    setScreen("tutorial");
  };

  const closeTutorial = () => {
    markTutorialSeen();
    setScreen(tutorialReturnScreen || "hook");
  };

  if (screen === "loading") {
    return (
      <BrainCoachLoadingState
        title={t("games.curiousMinds.title", "Curious Minds")}
        label={t("games.curiousMinds.preparing", "Preparing something curious...")}
        testId="curious-minds-flow-shell"
        presentationId="brain_coach.activity_session.memory.curious_minds.loading.touch"
        sceneId="brain_coach.activity_session.memory.curious_minds"
      />
    );
  }

  return (
    <BrainCoachActivityShell
      title={t("games.curiousMinds.title", "Curious Minds")}
      backLabel={t("common.exit", "Exit")}
      onBack={() => void exitGame()}
      showHeader={screen !== "close"}
      action={
        tutorialSeen && !["close", "error"].includes(screen) ? (
          <button
            type="button"
            onClick={openInstructions}
            aria-label={t("games.curiousMinds.instructions", "Instructions")}
            title={t("games.curiousMinds.instructions", "Instructions")}
            className="vyva-tap grid h-11 w-11 place-items-center rounded-full bg-white text-vyva-purple shadow-[0_14px_32px_rgba(80,52,109,0.12)] ring-1 ring-black/[0.05]"
          >
            <CircleHelp size={24} aria-hidden="true" />
          </button>
        ) : false
      }
      testId="curious-minds-flow-shell"
      presentationId={`brain_coach.activity_session.memory.curious_minds.${screen}.touch`}
      sceneId="brain_coach.activity_session.memory.curious_minds"
      sceneKind={screen === "close" ? "completion" : screen}
      sceneLayout={screen === "close" ? "modal_actions" : screen === "wonder" ? "idea_prompt" : "activity_panel"}
      state={screen === "close" ? "complete" : "default"}
    >
      <div className="mx-auto w-full max-w-[720px] pb-[calc(7rem+env(safe-area-inset-bottom))]" style={{ color: BRAND.ink }}>
        {screen === "tutorial" ? (
          <CoachIntro
            title={t("games.curiousMinds.tutorialTitle", "How it works")}
            action={t("games.curiousMinds.tutorialUnderstand", "I understand")}
            onStart={closeTutorial}
          >
            <CoachCue icon={<Sparkles size={27} />}>{t("games.curiousMinds.tutorialGuess", "Guess first")}</CoachCue>
            <CoachCue icon={<MessageCircle size={27} />} gold>{t("games.curiousMinds.tutorialIdeas", "Share ideas")}</CoachCue>
            <CoachCue icon={<RefreshCw size={27} />}>{t("games.curiousMinds.tutorialRemember", "Remember later")}</CoachCue>
            <ConsentChoice checked={consent} onChange={setConsent} />
          </CoachIntro>
        ) : null}

        {screen === "error" ? (
          <section className="mt-6 rounded-[28px] border bg-white p-6 text-center shadow-vyva-card" style={{ borderColor: BRAND.border }}>
            <h1 className="font-display text-2xl">{t("games.curiousMinds.title", "Curious Minds")}</h1>
            <p role="alert" className="mt-4 text-xl">{loadError}</p>
            <button
              type="button"
              onClick={() => void loadGame()}
              className="mt-7 inline-flex min-h-[72px] items-center justify-center gap-3 rounded-full px-6 text-[24px] font-black text-white shadow-vyva-card"
              style={{ background: BRAND.purple }}
            >
              <RefreshCw size={26} aria-hidden="true" />
              {t("games.curiousMinds.tryAgain", "Try again")}
            </button>
          </section>
        ) : null}

        {screen === "hook" ? (
          <section className="rounded-[26px] border bg-white p-4 text-center text-[#2B2233] shadow-vyva-card sm:p-6" style={{ borderColor: BRAND.border }}>
            <div className="mx-auto flex size-14 items-center justify-center rounded-[22px]" style={{ background: BRAND.softPurple, color: BRAND.purple }}>
              <Sparkles size={30} aria-hidden="true" />
            </div>

            {!hookRevealed ? (
              <>
                <h1 className="mx-auto mt-4 max-w-[23ch] font-display text-balance text-[24px] font-semibold leading-tight sm:text-[34px]">{hook?.fact_prompt}</h1>
                <div className="mt-4">
                  <PrivateInput
                    compact
                    value={hookGuessText}
                    onChange={setHookGuessText}
                    onSubmit={handleHookSubmit}
                    placeholder={t("games.curiousMinds.guessPlaceholder", "Your guess...")}
                    skipLabel={t("games.curiousMinds.skipGuess", "I don't know, tell me")}
                    onSkip={handleHookSkip}
                    submitLabel={t("common.continue", "Continue")}
                  />
                </div>
              </>
            ) : (
              <>
                {hookGuessText ? (
                  <p className="mt-4 text-[22px] font-black" style={{ color: BRAND.teal }}>
                    {t("games.curiousMinds.niceGuess", "Nice guess!")}
                  </p>
                ) : null}
                <p className="mx-auto mt-4 max-w-[620px] text-[26px] font-black leading-snug">{hook?.fact_answer}</p>
                <button
                  type="button"
                  onClick={() => setScreen("wonder")}
                  className="mt-5 min-h-[56px] w-full rounded-full px-4 text-[20px] font-black text-white shadow-vyva-card"
                  style={{ background: BRAND.purple }}
                >
                  {t("common.continue", "Continue")}
                </button>
              </>
            )}
          </section>
        ) : null}

        {screen === "wonder" ? (
          <section className="rounded-[26px] border bg-white p-4 text-center text-[#2B2233] shadow-vyva-card sm:p-6" style={{ borderColor: BRAND.border }}>
            <div className="mx-auto flex size-14 items-center justify-center rounded-[22px]" style={{ background: "#FFF7ED", color: "#B45309" }}>
              <BrainCircuit size={30} aria-hidden="true" />
            </div>
            <h1 className="mx-auto mt-4 max-w-[25ch] font-display text-balance text-[24px] font-semibold leading-tight sm:text-[34px]">{prompt?.prompt_text}</h1>

            {ideas.length > 0 ? (
              <div className="mt-3 flex max-h-32 flex-wrap justify-center gap-2 overflow-y-auto" aria-live="polite">
                {ideas.map((idea, index) => (
                  <span key={`${idea.text}-${index}`} className="rounded-[18px] border border-[#D8B4FE] bg-[#F3E8FF] px-3 py-2 text-[17px] font-bold text-[#4C1D95] [overflow-wrap:anywhere]">
                    {idea.text}
                  </span>
                ))}
              </div>
            ) : null}

            {lastEncouragement ? (
              <p className="mt-3 text-[20px] font-black" style={{ color: BRAND.teal }}>
                {lastEncouragement}
              </p>
            ) : null}

            <div className="mt-3">
              <PrivateInput
                compact
                value={ideaText}
                onChange={setIdeaText}
                onSubmit={handleIdeaSubmit}
                placeholder={t("games.curiousMinds.ideaPlaceholder", "Another idea...")}
                submitLabel={t("games.curiousMinds.addIdeaLabel", "Add idea")}
              />
            </div>

            <button
              type="button"
              onClick={() => setScreen("callback")}
              className="mt-1 min-h-12 rounded-full px-4 font-body text-[17px] font-extrabold text-[#6B21A8] underline underline-offset-4"
            >
              {t("games.curiousMinds.doneIdeas", "I can't think of more")}
            </button>
          </section>
        ) : null}

        {screen === "callback" ? (
          <section className="rounded-[26px] border bg-white p-4 text-center text-[#2B2233] shadow-vyva-card sm:p-6" style={{ borderColor: BRAND.border }}>
            <div className="mx-auto flex size-14 items-center justify-center rounded-[22px]" style={{ background: BRAND.tealPale, color: BRAND.teal }}>
              <RefreshCw size={30} aria-hidden="true" />
            </div>

            {!callbackRevealed ? (
              <>
                <h1 className="mx-auto mt-4 max-w-[25ch] font-display text-balance text-[24px] font-semibold leading-tight sm:text-[34px]">
                  {t("games.curiousMinds.callbackPrompt", "Earlier I told you something curious. Do you remember what it was?")}
                </h1>
                <div className="mt-3">
                  <PrivateInput
                    compact
                    value={callbackText}
                    onChange={setCallbackText}
                    onSubmit={handleCallbackSubmit}
                    placeholder={t("games.curiousMinds.callbackPlaceholder", "Whatever you remember...")}
                    skipLabel={t("games.curiousMinds.dontRemember", "I don't remember")}
                    onSkip={handleCallbackSkip}
                    submitLabel={t("common.continue", "Continue")}
                  />
                </div>
              </>
            ) : (
              <>
                <p className="mt-3 text-[20px] font-black" style={{ color: BRAND.teal }}>
                  {callbackAttempted
                    ? t("games.curiousMinds.callbackAck", "That's it! Here's a reminder:")
                    : t("games.curiousMinds.callbackReminder", "No worries, here's a reminder:")}
                </p>
                <p className="mx-auto mt-5 max-w-[680px] text-[30px] font-black leading-snug">{hook?.fact_answer}</p>
                <button
                  type="button"
                  onClick={() => void completeSession()}
                  disabled={saving}
                  className="mt-5 min-h-[56px] w-full rounded-full px-4 text-[20px] font-black text-white shadow-vyva-card disabled:opacity-50"
                  style={{ background: BRAND.purple }}
                >
                  {t("common.continue", "Continue")}
                </button>
              </>
            )}
          </section>
        ) : null}

        {screen === "close" ? (
          <BrainGameCompletionDialog
            gameName={t("games.curiousMinds.title", "Curious Minds")}
            title={t("games.curiousMinds.closeTitle", "Thanks for thinking with me today!")}
            notice={saveWarning}
            continueLabel={t("common.finish", "Finish")}
            replayLabel={participation ? undefined : t("common.playAgain", "Play again")}
            assessmentReturnLabel={assessmentPractice ? t("brainGames.resultActions.backToResults", "Back to my results") : undefined}
            assessmentReturnHint={
              assessmentPractice
                ? t("brainGames.resultActions.assessmentPracticeComplete", "Good. You practiced the area VYVA noticed.")
                : undefined
            }
            onContinue={onExit}
            onReplay={participation ? undefined : () => void loadGame()}
            onAssessmentReturn={assessmentPractice ? onAssessmentPracticeReturn : undefined}
            onClose={onExit}
            closeLabel={t("common.close", "Close")}
            disabled={saving}
          />
        ) : null}
      </div>
    </BrainCoachActivityShell>
  );
}

// TODO: Cross-session callback variant
// The current design tests same-session recall only. A cross-session variant
// could test longer-term consolidation once this version has engagement data.

// TODO: VYVA voice delivery
// This game is structurally suited to a pure voice conversation through the
// ElevenLabs Companion agent after the screen-based version validates content.

// TODO: Idea bank for personalisation
// An anonymised idea bank could later surface delightful answers as inspiration
// without compromising the private, judgment-free core game.

// TODO: Caregiver-visible engagement (not content)
// Caregiver dashboards may show participation only, never guesses or ideas.
