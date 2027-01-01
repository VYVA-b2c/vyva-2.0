import { StudioVoicePractice } from "@/components/brain/StudioVoicePractice";
import { ArrowLeft, BarChart3, Play, Plus, Sparkle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useBrainCoachNavigate as useNavigate } from "@/hooks/useBrainCoachNavigate";
import { VyvaIcon } from "@/components/brand/VyvaIcon";
import { CanonicalVoiceButton } from "@/components/CanonicalDetailFlowShell";
import {
  BRAIN_COACH_ACTIVITY_FLOW_ID,
  BRAIN_COACH_MAIN_SCENE_ID,
  BRAIN_COACH_MAIN_SHELL_CONTRACT,
  getBrainCoachPresentationAttributes,
} from "@/components/brain/brainCoachPresentation";
import { useScreenPresentation } from "@/design/screenPresentation";
import { BRAIN_COACH_MODULES, type BrainCoachModuleId } from "@/games/brainCoachCatalog";
import { useReadableTextSize } from "@/hooks/useReadableTextSize";
import { useHomeMasterTheme } from "@/hooks/useHomeMasterTheme";
import { cn } from "@/lib/utils";
import { CANONICAL_MENU_HEADER_CLASS, CANONICAL_MENU_ITEM_TITLE_CLASS } from "@/design/canonicalMenuTypography";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { BrainCoachProgress } from "@/lib/brainCoachReport";
import { brainCoachSessionBadge, latestCompletedSessionForModule } from "@/games/brainCoachModuleProgress";
import {
  getBrainCoachEnrollment,
  joinMemoryAndFocus,
  type BrainCoachEnrollmentResponse,
} from "@/lib/brainCoachEnrollment";

const bankCategory = {
  memory: "memory", reflexes: "focus", thinking: "logic", senses: "growth",
} as const satisfies Record<BrainCoachModuleId, string>;
type BankCounts = Record<(typeof bankCategory)[BrainCoachModuleId], number>;

export default function MindMemoryScreen() {
  const { t } = useTranslation();
  const bank = useQuery<BankCounts>({
    queryKey: ["/api/games/bank-counts"],
    retry: 1,
    refetchOnWindowFocus: true,
  });
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { isDark } = useHomeMasterTheme();
  const { size: readableTextSize } = useReadableTextSize();
  const { data: brainCoachProgress } = useQuery<BrainCoachProgress>({
    queryKey: ["/api/games/progress"],
    retry: false,
  });
  const { data: enrollmentData } = useQuery<BrainCoachEnrollmentResponse>({
    queryKey: ["/api/brain-coach/enrollment"],
    queryFn: getBrainCoachEnrollment,
    retry: false,
  });
  const joinProgram = useMutation({
    mutationFn: joinMemoryAndFocus,
    onSuccess: (data) => {
      queryClient.setQueryData(["/api/brain-coach/enrollment"], data);
      navigate("/brain-coach/program/memory_and_focus");
    },
  });
  const enrollment = enrollmentData?.enrollment;
  const mindPresentation = useScreenPresentation({
    screenId: "mind",
    presentationFamilyId: BRAIN_COACH_ACTIVITY_FLOW_ID,
    uiInstruction: "brain-coach.activity-session.menu",
  });

  return (
    <main
      data-testid="mind-memory-master-layout"
      data-home-master-theme={isDark ? "dark" : "light"}
      data-vyva-text-size={readableTextSize}
      {...mindPresentation.dataAttributes}
      {...getBrainCoachPresentationAttributes({
        approvedFrame: "brain_coach.activity_session.main",
        presentationId: "brain_coach.activity_session.main.touch",
        sceneId: BRAIN_COACH_MAIN_SCENE_ID,
        sceneKind: "main_menu",
        sceneLayout: "module_grid",
        shellContract: BRAIN_COACH_MAIN_SHELL_CONTRACT,
      })}
      className={cn(
        "prototype-shell relative min-h-[calc(100svh-112px)] w-full overflow-x-hidden",
        isDark
          ? "bg-[radial-gradient(circle_at_50%_-10%,#21162A_0%,#160D1C_46%,#110914_100%)] text-[#F7F0FF]"
          : "vyva-light-surface text-[#241C30]",
      )}
    >
      <div className="vyva-home-master-fixed-type mx-auto flex w-full max-w-[540px] flex-col px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-5 [@media(max-height:640px)]:pt-3 sm:px-7 md:max-w-[760px]">
        <header
          className="grid grid-cols-[40px_1fr_40px] items-center gap-3"
          data-testid="mind-memory-canonical-topbar"
        >
          <button
            type="button"
            aria-label={t("common.back", "Back")}
            data-testid="button-mind-memory-back"
            onClick={() => navigate("/menu")}
            className={cn(
              "vyva-tap grid h-10 !min-h-10 w-10 shrink-0 place-items-center rounded-full transition-colors duration-150",
              isDark
                ? "bg-white/[0.07] text-[#F7F0FF] ring-1 ring-inset ring-white/[0.18]"
                : "bg-white text-[#6B5173] ring-1 ring-black/[0.05] shadow-[0_14px_32px_rgba(80,52,109,0.12)]",
            )}
          >
            <VyvaIcon icon={ArrowLeft} size={18} strokeWidth={2.45} tone={isDark ? "inverse" : "brand"} />
          </button>

          <h1 className={`min-w-0 text-balance text-center text-inherit [overflow-wrap:anywhere] ${CANONICAL_MENU_HEADER_CLASS}`}>
            {t("mindMemory.heroTitle", "Brain Coach")}
          </h1>

          <div className="relative flex justify-end">
            <CanonicalVoiceButton
              label={t("mindMemory.heroAction", "Talk to VYVA")}
              contextHint={t(
                "mindMemory.voiceContext",
                "Mind and memory support. Ask about memory, mood, confusion, focus, sleep, and safe next steps.",
              )}
              agentSlug="brain-coach"
              dynamicVariables={{ app_entrypoint: "mind_memory_canonical_topbar" }}
              testId="button-mind-memory-voice"
            />
          </div>
        </header>

        <StudioVoicePractice />

        {joinProgram.isError ? (
          <p role="alert" className="mt-4 rounded-2xl bg-red-50 px-4 py-3 text-sm font-bold text-red-800">
            {joinProgram.error instanceof Error ? joinProgram.error.message : "Could not join Memory & Focus"}
          </p>
        ) : null}

        {enrollment && (
          <button
            type="button"
            data-testid="card-brain-coach-active-program"
            className="vyva-tap mt-5 flex w-full items-center gap-3 [@media(max-height:640px)]:mt-3 [@media(max-height:640px)]:py-2 rounded-[24px] bg-[#6B21A8] px-5 py-4 text-left text-white shadow-vyva-card hover:bg-[#5D1B96]"
            onClick={() => navigate(`/brain-coach/program/${enrollment.program_key}`)}
          >
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-bold text-[#FFE7A3]">{t("common.continue", "Continue")}</span>
              <span className="block font-display text-[22px] font-semibold leading-tight [overflow-wrap:anywhere]">{enrollment.name}</span>
              <span className="sr-only">{enrollment.sessions_completed} sessions completed</span>
            </span>
            <span className="grid size-11 shrink-0 place-items-center rounded-full bg-white text-vyva-purple">
              <Play size={20} fill="currentColor" className="ml-0.5" aria-hidden="true" />
            </span>
          </button>
        )}

        <section
          className="mt-5 grid grid-cols-2 gap-3 sm:gap-4 [@media(max-height:640px)]:mt-3"
          data-testid="mind-memory-cards"
          data-card-layout="canonical-health-hub-grid"
          aria-label={t("mindMemory.library.chooseSkill", "Choose a skill")}
        >
          {BRAIN_COACH_MODULES.map((module) => {
            const count = bank.data?.[bankCategory[module.id]];
            const latestSession = latestCompletedSessionForModule(brainCoachProgress, module.id);
            const progress = latestSession ? brainCoachSessionBadge(latestSession) : null;
            const title = t(module.titleKey, module.title);
            const statusId = `${module.testId}-status`;

            return (
              <button
                key={module.id}
                type="button"
                data-testid={module.testId}
                data-vyva-card-layout="canonical-menu"
                aria-label={title}
                aria-describedby={progress ? `${statusId} ${statusId}-progress` : statusId}
                onClick={() => navigate(module.route)}
                className={cn(
                  "vyva-tap group flex min-h-[166px] min-w-0 flex-col items-center justify-center gap-3 rounded-[26px] border px-2 py-4 text-center transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vyva-purple sm:min-h-[188px] [@media(max-height:640px)]:min-h-[132px] [@media(max-height:640px)]:gap-1 [@media(max-height:640px)]:py-2",
                  isDark
                    ? "border-white/15 bg-white/[0.065] hover:bg-white/10"
                    : "border-[#E9E0F0] bg-white shadow-[0_6px_18px_rgba(54,35,78,0.06)] hover:border-[#BE9DDE]",
                )}
              >
                <span
                  aria-hidden="true"
                  data-testid={`${module.testId}-icon`}
                  data-vyva-icon-tile={module.iconAccent}
                  className="relative grid size-[74px] place-items-center rounded-full motion-safe:transition-transform motion-safe:group-hover:scale-105 sm:size-[84px] [@media(max-height:640px)]:size-12 [@media(max-height:640px)]:[&>svg:first-child]:size-8"
                  style={{ backgroundColor: module.tone.iconBg }}
                >
                  <VyvaIcon icon={module.icon} accent={module.iconAccent} size={40} strokeWidth={2.25} tone="brand" />
                  <Sparkle className="absolute -right-0.5 top-1 [@media(max-height:640px)]:-right-1 [@media(max-height:640px)]:top-0 [@media(max-height:640px)]:size-3 text-[#F5AA19]" size={17} fill="currentColor" />
                  <span className="absolute bottom-3 left-0 [@media(max-height:640px)]:-left-1 size-2 rounded-full" style={{ backgroundColor: module.tone.borderColor }} />
                </span>
                <span className="w-full">
                  <span data-testid={`${module.testId}-title`} className={cn(CANONICAL_MENU_ITEM_TITLE_CLASS, "block text-balance leading-tight [overflow-wrap:anywhere]")}>
                    {title}
                  </span>
                  <span id={statusId} data-testid={statusId} className={cn("mt-1 block text-[15px] font-semibold leading-tight", isDark ? "text-[#DCCFEF]" : "text-[#695975]")}>
                    {!bank.isError && typeof count === "number" && Number.isSafeInteger(count) && count >= 0
                      ? t("reports.brainCoach.gamesCount", count === 1 ? "{{count}} game" : "{{count}} games", { count }).replace("{{count}}", String(count))
                      : bank.isLoading ? "…" : "—"}
                  </span>
                  {progress && <span id={`${statusId}-progress`} className="sr-only">{progress.accessible}</span>}
                </span>
              </button>
            );
          })}
        </section>

        <button
          type="button"
          data-testid="button-brain-coach-progress"
          onClick={() => navigate("/informes/brain-coach", { state: { fromBrainCoach: true } })}
          className={cn(
            "vyva-tap mt-4 flex min-h-14 items-center justify-center gap-2 rounded-full border px-4 py-2 text-[18px] font-bold",
            isDark ? "border-white/20 bg-white/[0.06] text-[#E0CEFF]" : "border-[#EADDF4] bg-white text-vyva-purple shadow-sm",
          )}
        >
          <VyvaIcon icon={BarChart3} accent="trend" size={23} tone={isDark ? "inverse" : "brand"} />
          {t("reports.brainCoach.progress", "My progress")}
        </button>

        {!enrollment && enrollmentData?.self_enrollable && (
          <button
            type="button"
            data-testid="card-brain-coach-self-enroll"
            disabled={joinProgram.isPending}
            className={cn(
              "vyva-tap mt-4 flex min-h-14 items-center justify-center gap-2 rounded-full border px-4 py-2 text-[17px] font-bold disabled:opacity-60",
              isDark ? "border-white/25 text-[#E0CEFF]" : "border-[#D6BCEB] bg-white text-vyva-purple",
            )}
            onClick={() => joinProgram.mutate()}
          >
            <Plus size={20} aria-hidden="true" />
            {joinProgram.isPending ? "Joining Memory & Focus…" : "Join Memory & Focus"}
            <span className="sr-only">Optional program · about 7 minutes · four times a week</span>
          </button>
        )}
      </div>
    </main>
  );
}
