import { useState } from "react";
import { GameHistory, historyCopy } from "./GameHistory";
import { useAuth } from "@/contexts/AuthContext";
import { ExerciseHistory } from "./ExerciseHistory";
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import {
  BarChart3,
  Brain,
  ChevronDown,
  History,
  Sparkle,
  BookOpen,
  Compass,
  Ear,
  Gauge,
  Leaf,
  Lightbulb,
  ListChecks,
  MessageSquareText,
  Play,
  RefreshCw,
  Share,
  Target,
  type LucideIcon,
} from "lucide-react";
import { getBrainCoachActivity } from "@/games/brainCoachCatalog";
import { VyvaIcon } from "@/components/brand/VyvaIcon";
import { useHomeMasterTheme } from "@/hooks/useHomeMasterTheme";
import { HomeMasterDetailShell } from "@/components/health/HomeMasterDetailShell";
import { CanonicalVoiceButton } from "@/components/CanonicalDetailFlowShell";
import { useToast } from "@/hooks/use-toast";
import { useAppLanguage } from "@/i18n";
import { areaForDomain, type BrainCoachArea } from "../../shared/brainCoachAreas";
import type { BrainCoachProgress, BrainCoachSession } from "@/lib/brainCoachReport";
import {
  activityLabel,
  strongestBrainCoachDomain,
  translatedArea,
  buildBrainCoachNextSteps,
  buildBrainCoachShareText,
  hasBrainCoachData,
} from "@/lib/brainCoachReport";

const AREA_ORDER: BrainCoachArea[] = ["memory", "attention", "executive_function", "language", "processing_speed", "spatial_navigation", "sensory", "knowledge"];
const AREA_ICONS: Record<BrainCoachArea, LucideIcon> = {
  memory: Lightbulb,
  attention: Target,
  executive_function: ListChecks,
  language: MessageSquareText,
  processing_speed: Gauge,
  spatial_navigation: Compass,
  sensory: Ear,
  knowledge: BookOpen,
};
const STATUS_STYLES = {
  above: "bg-[#DCFCE7] text-[#14532D]",
  usual: "bg-[#EDE9FE] text-[#4C1D95]",
  below: "bg-[#FEF3C7] text-[#78350F]",
} as const;
const STATUS_FALLBACK = {
  above: "Higher than usual",
  usual: "Usual for you",
  below: "Lower than usual",
  building: "Learning your usual level",
} as const;

const primaryButton = "vyva-tap flex min-h-14 w-full items-center justify-center gap-2 rounded-full bg-[#6B21A8] px-4 py-3 text-[19px] font-bold text-white shadow-sm hover:bg-[#5D1B96]";
const disclosure = "group rounded-[22px] border px-4 shadow-sm";
const heading = "flex min-h-[56px] cursor-pointer list-none items-center gap-3 [@media(max-width:350px)]:gap-2 py-2 text-[18px] font-bold leading-tight [&::-webkit-details-marker]:hidden";
const chevron = "ml-auto shrink-0 group-open:rotate-180";

function recentSessionDateLabel(iso: string | null | undefined, locale: string, t: ReturnType<typeof useTranslation>["t"]) {
  if (!iso) return "";
  const playedAt = new Date(iso);
  if (Number.isNaN(playedAt.getTime())) return "";

  const today = new Date();
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const startOfPlayedDay = new Date(playedAt.getFullYear(), playedAt.getMonth(), playedAt.getDate());
  const dayDifference = Math.round((startOfToday.getTime() - startOfPlayedDay.getTime()) / 86_400_000);
  const date = dayDifference === 0
    ? t("reports.brainCoach.today", "Today")
    : dayDifference === 1
      ? t("reports.brainCoach.yesterday", "Yesterday")
      : new Intl.DateTimeFormat(locale, {
          day: "numeric",
          month: "short",
          ...(playedAt.getFullYear() === today.getFullYear() ? {} : { year: "numeric" as const }),
        }).format(playedAt);
  const time = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(playedAt);
  return `${date}, ${time}`;
}

function RecentSessionRow({ session }: { session: BrainCoachSession }) {
  const { t } = useTranslation();
  const { language } = useAppLanguage();
  const game = getBrainCoachActivity(session.activityType);
  const dateTime = recentSessionDateLabel(session.playedAt, language, t);
  return (
    <li className="py-3">
      <p className="text-[18px] font-bold leading-tight">{game ? t(game.titleKey, game.title) : activityLabel(session.activityType, language)}</p>
      {session.source === "think_touch" && (
        <p className="mt-1 text-[16px] font-semibold">
          {t("common.level", "Level")} {session.difficulty}
          {session.score != null && ` · ${Math.ceil(session.score)} / 5`}
          {session.accuracyPct != null && ` · ${Math.ceil(session.accuracyPct)}%`}
        </p>
      )}
      <p className="mt-1 text-[16px] font-medium leading-snug opacity-85">
        {dateTime && dateTime + " · "}{translatedArea(t, session.domain)}
      </p>
    </li>
  );
}

export default function BrainCoachReportScreen() {
  const { t } = useTranslation();
  const { language } = useAppLanguage();
  const navigate = useNavigate();
  const { state } = useLocation();
  const { isDark } = useHomeMasterTheme();
  const card = isDark ? "border-white/15 bg-[#2B2038]" : "border-[#EADDF4] bg-white";
  const accent = isDark ? "text-[#E0CEFF]" : "text-vyva-purple";
  const divider = isDark ? "divide-white/15" : "divide-[#EEE6F5]";
  const { toast } = useToast();
  const { user } = useAuth();
  const personal = Boolean(user && !user.needsProfileSelection && !user.needsProfileSetup &&
    (!user.activeProfileId || user.activeProfileId === user.id) &&
    (!user.activeProfileRole || user.activeProfileRole === "elder"));
  const { data: progress, isLoading, isError, refetch } = useQuery<BrainCoachProgress>({
    queryKey: [personal ? "/api/games/progress?exercises=1&history=1" : "/api/games/progress",
      user?.id, user?.activeProfileId, user?.activeProfileRole],
    enabled: Boolean(user),
    gcTime: 0,
    retry: false,
  });

  const hasExercises = personal && Boolean(progress?.exercises?.rows.length || progress?.exercisesUnavailable);
  const summary = progress?.summary;
  const hasData = hasBrainCoachData(progress);
  const nextStep = hasData ? buildBrainCoachNextSteps(progress, t, language)[0] : null;
  const mostPracticed = strongestBrainCoachDomain(progress);
  const [historyOpen, setHistoryOpen] = useState(false);
  const history = (
    <details className={`${disclosure} ${card}`} onToggle={e => setHistoryOpen(e.currentTarget.open)}>
      <summary className={heading}>
        <VyvaIcon icon={History} accent="dot" tone={isDark ? "inverse" : "brand"} size={24} />
        <span className="min-w-0">{historyCopy(language)[0]}</span>
        <ChevronDown className={chevron} size={21} aria-hidden="true" />
      </summary>
      {historyOpen && (hasExercises ? (
        <ExerciseHistory key={user?.id} data={progress?.exercises} language={language} retry={() => refetch()}
          divider={divider} sessions={hasData} />
      ) : <GameHistory language={language} divider={divider} />)}
    </details>
  );
  const recentSessions = (progress?.history ?? []).slice(0, 3);
  const performance = progress?.performance;
  const seconds = summary?.totalDurationSeconds ?? 0;
  const minutes = seconds > 0 && seconds < 60 ? "<1" : Math.max(0, Math.ceil(seconds / 60));
  const performanceByArea = new Map((performance?.areas ?? []).map((item) => [item.area, item]));
  const orderedAreas = (progress?.domains ?? [])
    .map((domain) => {
      const area = (areaForDomain(domain.domain) ?? domain.domain) as BrainCoachArea;
      return { domain, area, performance: performanceByArea.get(area) };
    })
    .sort((left, right) => {
      const statusOrder = Number(!left.performance) - Number(!right.performance);
      return statusOrder || AREA_ORDER.indexOf(left.area) - AREA_ORDER.indexOf(right.area);
    });

  const copySummary = async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard is unavailable");
      await navigator.clipboard.writeText(buildBrainCoachShareText(progress, t, language));
      toast({
        title: t("reports.brainCoach.copyDone", "Brain Coach summary copied"),
        description: t("reports.brainCoach.copyDoneSub", "Ready to share when you need it."),
      });
    } catch {
      toast({
        title: t("reports.brainCoach.copyFailed", "Could not copy the summary"),
        description: t("reports.brainCoach.copyFailedSub", "Please try again in a moment."),
        variant: "destructive",
      });
    }
  };

  const shareSummary = async () => {
    const text = buildBrainCoachShareText(progress, t, language);
    if (navigator.share) {
      try {
        await navigator.share({ text });
        return;
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return;
        // Fall through to the clipboard when native sharing genuinely fails.
      }
    }
    await copySummary();
  };

  return (
    <HomeMasterDetailShell
      title={<span className="[@media(max-width:360px)]:text-[20px]">{t("reports.brainCoach.progress", "My progress")}</span>}
      onBack={() => navigate(state?.fromBrainCoach ? "/mind-memory" : "/informes")}
      backLabel={t("informes.back", "Back")}
      testId="brain-coach-report-shell"
      action={(
        <CanonicalVoiceButton
          label={t("common.talkToVyva", "Talk to VYVA")}
          contextHint={t("reports.brainCoach.voiceContext", "Help me understand my Brain Coach report and choose what to practice next.")}
          agentSlug="brain-coach"
          dynamicVariables={{ app_entrypoint: "brain_coach_report" }}
          testId="button-brain-coach-report-voice"
        />
      )}
    >
      <div className="space-y-2.5 font-body [overflow-wrap:anywhere]">
        {isLoading ? (
          <div className="grid gap-3" aria-busy="true">
            {[0, 1, 2].map((item) => <div key={item} className={`h-24 animate-pulse rounded-[22px] ${card}`} />)}
          </div>
        ) : isError ? (
          <section className={`space-y-4 rounded-[26px] border p-5 text-center ${card}`} data-testid="brain-coach-report-error">
            <h2 className="text-[21px] font-bold">{t("reports.brainCoach.errorTitle", "Couldn’t load your progress")}</h2>
            <button type="button" className={primaryButton} onClick={() => refetch()} data-testid="button-retry-brain-coach-report">
              <RefreshCw size={21} aria-hidden="true" />
              {t("reports.brainCoach.retry", "Try again")}
            </button>
          </section>
        ) : !hasData && hasExercises ? history : !hasData ? (
          <section className={`rounded-[28px] border px-5 py-7 text-center shadow-sm ${card}`}>
            <span className="relative mx-auto grid size-20 place-items-center rounded-full bg-[#F5F3FF]">
              <VyvaIcon icon={Brain} size={44} accent="spark" />
              <Sparkle className="absolute right-0 top-1 text-[#F5AA19]" size={19} fill="currentColor" aria-hidden="true" />
            </span>
            <h2 className="mt-5 text-balance font-display text-[24px] font-semibold leading-tight">{t("reports.brainCoach.emptyTitle", "Ready for your first game")}</h2>
            <p className="mx-auto mb-6 mt-2 max-w-sm text-balance text-[18px] leading-snug opacity-85">{t("reports.brainCoach.emptyCard", "Finish a game to see your progress here.")}</p>
            <button type="button" className={primaryButton} onClick={() => navigate("/mind-memory")} data-testid="button-start-brain-coach-games">
              <Play size={19} fill="currentColor" aria-hidden="true" />
              {t("reports.brainCoach.start", "Start a game")}
            </button>
          </section>
        ) : (
          <>
            <section className="rounded-[26px] bg-gradient-to-br from-[#7627B7] to-[#491582] px-3 py-4 text-white shadow-vyva-card">
              <div className="grid grid-cols-3 divide-x divide-white/25 text-center" data-testid="brain-coach-facts">
                {[
                  [summary?.completedSessions ?? 0, summary?.completedSessions === 1 ? t("reports.brainCoach.oneGame", "game") : t("reports.brainCoach.factGames", "games")],
                  [summary?.streakDays ?? 0, summary?.streakDays === 1 ? t("reports.brainCoach.oneDay", "day streak") : t("reports.brainCoach.factStreak", "day streak")],
                  [minutes, minutes === 1 ? t("reports.brainCoach.oneMinute", "minute") : t("reports.brainCoach.factMinutes", "minutes")],
                ].map(([value, label]) => (
                  <div key={label} className="min-w-0 px-1">
                    <p className="text-[32px] font-extrabold leading-none tabular-nums">{value}</p>
                    <p className="mt-1 text-balance text-[16px] font-semibold leading-tight">{label}</p>
                  </div>
                ))}
              </div>
              {mostPracticed && mostPracticed.completedSessions > 0 && (
                <div className="mx-1 mt-3 flex items-center justify-center gap-2 border-t border-white/25 pt-2 text-center text-[16px] leading-tight">
                  <Sparkle className="shrink-0 text-[#FFD36E]" size={18} fill="currentColor" aria-hidden="true" />
                  <p>{t("reports.brainCoach.mostPracticed", "Most practiced")} · <strong>{translatedArea(t, mostPracticed.domain)}</strong></p>
                </div>
              )}
            </section>

            <section className={`rounded-[24px] border px-4 py-3 text-center shadow-sm ${card}`} data-testid="brain-coach-next-steps">
              <p className="mb-2 text-balance text-[18px] font-semibold leading-snug">{nextStep}</p>
              <button type="button" className={primaryButton} onClick={() => navigate("/mind-memory")} data-testid="button-start-brain-coach-games">
                <Play size={19} fill="currentColor" aria-hidden="true" />
                {t("reports.brainCoach.practice", "Practice now")}
              </button>
            </section>

            {(orderedAreas.length > 0 || (performance?.relaxationMinutes ?? 0) > 0) && (
              <details className={`${disclosure} ${card}`} data-testid="brain-coach-performance">
                <summary className={heading}>
                  <VyvaIcon icon={BarChart3} accent="trend" tone={isDark ? "inverse" : "brand"} size={24} />
                  <span className="min-w-0">{t("reports.brainCoach.practiceAreas", "Practice by area")}</span>
                  <ChevronDown className={chevron} size={21} aria-hidden="true" />
                </summary>
                {performance && orderedAreas.length > 0 && (
                  <p className="pb-2 text-[16px] leading-snug opacity-85">{t("reports.brainCoach.comparedNote", "Compared only with your own recent games.")}</p>
                )}
                <div className={`divide-y pb-1 ${divider}`}>
                  {orderedAreas.map(({ domain, area, performance: areaPerformance }) => {
                    const status = areaPerformance?.status ?? (performance ? "building" : undefined);
                    return (
                      <div key={domain.domain} className="flex items-start gap-3 py-3" data-testid={"brain-coach-performance-" + area}>
                        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-[#F5F3FF]">
                          <VyvaIcon icon={AREA_ICONS[area] ?? Target} size={22} />
                        </span>
                        <div className="min-w-0 flex-1 leading-tight">
                          <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
                            <p className="text-[18px] font-bold">{translatedArea(t, area)}</p>
                            <p className="text-[16px] font-semibold opacity-85">{t("reports.brainCoach.gamesCount", { count: domain.completedSessions })}</p>
                          </div>
                          {status === "building" ? (
                            <p className="mt-1 text-[16px] font-medium opacity-85">{t("reports.brainCoach.status.building", STATUS_FALLBACK.building)}</p>
                          ) : status ? (
                            <span className={"mt-1 inline-flex rounded-full px-3 py-1 text-[16px] font-bold " + STATUS_STYLES[status]}>{t("reports.brainCoach.status." + status, STATUS_FALLBACK[status])}</span>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                  {performance && performance.relaxationMinutes > 0 && (
                    <div className="flex items-center gap-3 py-3">
                      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-[#ECFDF5] text-[#14532D]"><Leaf size={21} aria-hidden="true" /></span>
                      <p className="text-[16px] font-semibold">{t("reports.brainCoach.relaxationThisWeek", "Relaxation this week: {{count}} min", { count: performance.relaxationMinutes })}</p>
                    </div>
                  )}
                </div>
              </details>
            )}

            {recentSessions.length > 0 && (
              <details className={`${disclosure} ${card}`} data-testid="brain-coach-recent-sessions">
                <summary className={heading}>
                  <VyvaIcon icon={History} accent="dot" tone={isDark ? "inverse" : "brand"} size={24} />
                  <span className="min-w-0">{t("reports.brainCoach.recentTitle", "Recent games")}</span>
                  <ChevronDown className={chevron} size={21} aria-hidden="true" />
                </summary>
                <ul className={`divide-y pb-1 ${divider}`}>
                  {recentSessions.map((session, index) => <RecentSessionRow key={session.id ?? index} session={session} />)}
                </ul>
              </details>
            )}

            {history}

            <button type="button" onClick={() => void shareSummary()} data-testid="button-copy-brain-coach-report"
              className={`vyva-tap flex min-h-12 w-full items-center justify-center gap-2 rounded-full text-[18px] font-bold ${accent}`}>
              <Share size={20} aria-hidden="true" />
              {t("reports.brainCoach.shareFamily", "Share with family")}
            </button>
            <p className="mx-auto max-w-md text-balance text-center text-[15px] leading-snug opacity-80">
              {t("reports.brainCoach.note", "This shows your practice only. It isn’t a medical assessment or diagnosis.")}
            </p>
          </>
        )}
      </div>
    </HomeMasterDetailShell>
  );
}
