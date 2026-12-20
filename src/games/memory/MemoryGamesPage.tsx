import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { useBrainCoachNavigate as useNavigate } from "@/hooks/useBrainCoachNavigate";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/i18n";
import { BrainCoachFlowShell } from "@/components/brain/BrainCoachFlowShell";
import { CanonicalBrainCoachActivityCard } from "@/components/brain/CanonicalBrainCoachActivityCard";
import { CanonicalVoiceButton } from "@/components/CanonicalDetailFlowShell";
import {
  getBrainCoachActivitiesForModule,
  getBrainCoachActivityByMemoryGame,
  getBrainCoachActivityPath,
  getBrainCoachModule,
} from "../brainCoachCatalog";
import { getGameTitle, MEMORY_GAME_ORDER } from "./memoryGameRegistry";
import { selectGamePlan, selectNextMemoryGame } from "./progressionEngine";
import type { MemoryGameType, Recommendation } from "./types";

const FALLBACK_USER_ID = "vyva-local-user";

const MemoryGamesPage = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { language, t } = useLanguage();
  const userId = user?.id ?? FALLBACK_USER_ID;
  const module = getBrainCoachModule("memory");

  const [recommendation, setRecommendation] = useState<Recommendation | null>(null);
  const [manualPlans, setManualPlans] = useState<Record<MemoryGameType, Recommendation>>({} as Record<MemoryGameType, Recommendation>);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const firstAdditionalGame = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!expanded || loading) return;
    const first = firstAdditionalGame.current;
    first?.focus({ preventScroll: true });
    first?.scrollIntoView?.({ block: "start" });
  }, [expanded, loading]);

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      const [recommended, ...plans] = await Promise.all([
        selectNextMemoryGame(userId, language),
        ...MEMORY_GAME_ORDER.map((gameType) => selectGamePlan(userId, gameType, language)),
      ]);

      if (!active) return;

      setRecommendation(recommended);
      setManualPlans(
        plans.reduce((accumulator, plan) => {
          accumulator[plan.gameType] = plan;
          return accumulator;
        }, {} as Record<MemoryGameType, Recommendation>),
      );
      setLoading(false);
    }

    void load();
    return () => {
      active = false;
    };
  }, [language, userId]);

  const recommendedActivity = recommendation ? getBrainCoachActivityByMemoryGame(recommendation.gameType) : undefined;
  const availableGameTypes = useMemo(() => {
    if (loading) return [];
    if (!recommendation) return MEMORY_GAME_ORDER;
    return MEMORY_GAME_ORDER.filter((gameType) => gameType !== recommendation.gameType);
  }, [loading, recommendation]);
  const availableMemoryActivities = useMemo(() => {
    if (loading) return [];
    return getBrainCoachActivitiesForModule("memory").filter((activity) => (
      !activity.memoryGameType || availableGameTypes.includes(activity.memoryGameType)
    ));
  }, [availableGameTypes, loading]);

  const openPlan = (plan: Recommendation) => {
    const activity = getBrainCoachActivityByMemoryGame(plan.gameType);
    const route = activity ? getBrainCoachActivityPath(activity.id) : `/memory-games/${plan.gameType}`;
    navigate(`${route}?level=${plan.level}&variant=${plan.variantId}`);
  };

  const openStandaloneActivity = (activityId: string) => {
    navigate(getBrainCoachActivityPath(activityId));
  };

  return (
    <BrainCoachFlowShell
      testId="memory-games-flow-shell"
      title={t(module.titleKey, module.title)}
      icon={module.icon}
      iconAccent={module.iconAccent}
      iconBg={module.tone.iconBg}
      iconColor={module.tone.iconColor}
      presentationId={module.presentationId}
      sceneId={module.sceneId}
      action={(
        <CanonicalVoiceButton
          contextHint="Brain Coach memory activities"
          agentSlug="brain-coach"
          dynamicVariables={{ app_entrypoint: "brain_coach_memory" }}
          label={t("common.talkToVyva", "Talk to VYVA")}
          testId="button-memory-category-voice"
        />
      )}
    >
      <section id="memory-game-choices" className="grid gap-3 md:grid-cols-2 [@media(max-height:640px)]:gap-2" data-scene-layout="activity_grid" aria-busy={loading}>
        {loading ? (
          <p role="status" className="py-5 text-center text-lg font-semibold md:col-span-2">{t("common.loading")}</p>
        ) : recommendation && recommendedActivity ? (
          <CanonicalBrainCoachActivityCard
            featured
            activity={recommendedActivity}
            title={getGameTitle(recommendation.gameType, language)}
            onClick={() => openPlan(recommendation)}
          />
        ) : null}
        {(expanded ? availableMemoryActivities : availableMemoryActivities.slice(0, 3)).map((activity, index) => {
          const plan = activity.memoryGameType ? manualPlans[activity.memoryGameType] : null;
          return (
            <CanonicalBrainCoachActivityCard
              key={activity.id}
              buttonRef={index === 3 ? firstAdditionalGame : undefined}
              activity={activity}
              title={activity.memoryGameType ? getGameTitle(activity.memoryGameType, language) : undefined}
              onClick={() => plan ? openPlan(plan) : openStandaloneActivity(activity.id)}
            />
          );
        })}
        {availableMemoryActivities.length > 3 && (
          <button
            type="button"
            className="flex min-h-12 scroll-mb-32 items-center justify-center gap-2 rounded-full border border-[#D6BCEB] px-5 py-2 text-[17px] font-bold text-vyva-purple md:self-center [[data-home-master-theme=dark]_&]:border-white/25 [[data-home-master-theme=dark]_&]:text-[#E0CEFF]"
            aria-expanded={expanded}
            aria-controls="memory-game-choices"
            onClick={() => setExpanded((value) => !value)}
          >
            {t(expanded ? "common.showFewerGames" : "brainGames.resultActions.moreGames")}
            {expanded ? <ChevronUp size={20} aria-hidden="true" /> : <ChevronDown size={20} aria-hidden="true" />}
          </button>
        )}
      </section>
    </BrainCoachFlowShell>
  );
};

export default MemoryGamesPage;
