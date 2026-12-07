import { ArrowLeft, Play } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useBrainCoachNavigate as useNavigate } from "@/hooks/useBrainCoachNavigate";
import { VyvaIcon } from "@/components/brand/VyvaIcon";
import { CanonicalVoiceButton } from "@/components/CanonicalDetailFlowShell";
import { CanonicalMenuTile } from "@/components/CanonicalMenuTile";
import { MENU_GRID_CLASS } from "@/design/canonicalMenuLayout";
import {
  BRAIN_COACH_ACTIVITY_FLOW_ID,
  BRAIN_COACH_MAIN_SCENE_ID,
  BRAIN_COACH_MAIN_SHELL_CONTRACT,
  getBrainCoachPresentationAttributes,
} from "@/components/brain/brainCoachPresentation";
import { useScreenPresentation } from "@/design/screenPresentation";
import { BRAIN_COACH_MODULES, getBrainCoachActivitiesForModule } from "@/games/brainCoachCatalog";
import { useReadableTextSize } from "@/hooks/useReadableTextSize";
import { useHomeMasterTheme } from "@/hooks/useHomeMasterTheme";
import { cn } from "@/lib/utils";
import { CANONICAL_MENU_HEADER_CLASS } from "@/design/canonicalMenuTypography";
import { useQuery } from "@tanstack/react-query";
import type { BrainCoachProgress } from "@/lib/brainCoachReport";
import { brainCoachSessionBadge, latestCompletedSessionForModule } from "@/games/brainCoachModuleProgress";
import {
  loadCurrentB2CBrainCoachAssignment,
  type BrainCoachAssignmentVersionView,
} from "@/lib/brainCoachAssignments";

export default function MindMemoryScreen() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { isDark } = useHomeMasterTheme();
  const { size: readableTextSize } = useReadableTextSize();
  const { data: brainCoachProgress } = useQuery<BrainCoachProgress>({
    queryKey: ["/api/games/progress"],
    retry: false,
  });
  const { data: assignmentData } = useQuery<{ assignment: BrainCoachAssignmentVersionView | null }>({
    queryKey: ["/api/brain-coach/assignments/current"],
    queryFn: loadCurrentB2CBrainCoachAssignment,
    retry: false,
  });
  const assignment = assignmentData?.assignment;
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
        "prototype-shell relative min-h-[calc(100svh-136px)] w-full overflow-x-hidden",
        isDark
          ? "bg-[radial-gradient(circle_at_50%_-10%,#21162A_0%,#160D1C_46%,#110914_100%)] text-[#F7F0FF]"
          : "bg-[radial-gradient(circle_at_50%_0%,#F4EAFB_0%,#FFF9F3_72%)] text-[#241C30]",
      )}
    >
      <div className="canonical-submenu-frame vyva-home-master-fixed-type mx-auto flex min-h-[calc(100svh-136px)] w-full flex-col">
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
            <VyvaIcon icon={ArrowLeft} size={18} strokeWidth={2.45} tone="brand" />
          </button>

          <h1 className={`truncate text-center text-inherit ${CANONICAL_MENU_HEADER_CLASS}`}>
            {t("home.master.cards.mindMemoryShortTitle", "Brain Power")}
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

        {assignment ? (
          <section
            className={cn(
              "mt-6 rounded-[20px] border p-4",
              isDark ? "border-white/15 bg-white/[0.06]" : "border-[#E5D7F2] bg-white/80 shadow-[0_14px_32px_rgba(80,52,109,0.10)]",
            )}
            data-testid="brain-coach-current-plan"
          >
            <p className="text-[12px] font-black uppercase tracking-[0.12em] text-[#9A63C5]">Your plan · v{assignment.version}</p>
            <h2 className="mt-1 text-[20px] font-black">Ready for today’s practice?</h2>
            {assignment.state === "paused" ? (
              <p className="mt-2 text-[14px] font-semibold opacity-75">Your Brain Coach plan is paused. You can resume it from your preferences.</p>
            ) : (
              <div className="mt-3 flex flex-wrap gap-2">
                {assignment.programs.touch ? (
                  <button
                    type="button"
                    onClick={() => navigate(`/brain-coach/program/${encodeURIComponent(assignment.programs.touch!)}`)}
                    className="vyva-tap inline-flex min-h-11 items-center gap-2 rounded-full bg-[#6b21a8] px-5 py-2 text-[14px] font-black text-white"
                    data-testid="button-brain-coach-start-touch"
                  >
                    <Play className="h-4 w-4" />
                    Start with Touch
                  </button>
                ) : null}
                {assignment.programs.voice ? (
                  <CanonicalVoiceButton
                    label="Start with Voice"
                    contextHint="Start the active Brain Coach voice assignment. Read only the questions returned by VYVA."
                    agentSlug="brain-coach"
                    dynamicVariables={{ app_entrypoint: "brain_coach_active_assignment", assignment_id: assignment.assignmentId }}
                    testId="button-brain-coach-start-voice"
                  />
                ) : null}
              </div>
            )}
          </section>
        ) : null}

        <section
          className={`mt-7 ${MENU_GRID_CLASS}`}
          data-testid="mind-memory-cards"
          data-card-layout="canonical-health-hub-grid"
          aria-label={t("mindMemory.library.chooseSkill", "Choose a skill")}
        >
          {BRAIN_COACH_MODULES.map((module) => {
            const activityCount = getBrainCoachActivitiesForModule(module.id).length;
            const latestSession = latestCompletedSessionForModule(brainCoachProgress, module.id);
            const progressBadge = latestSession ? brainCoachSessionBadge(latestSession) : null;

            return (
              <CanonicalMenuTile key={module.id} testId={module.testId}
                onClick={() => navigate(module.route)} title={t(module.titleKey, module.title)}
                icon={module.icon} accent={module.iconAccent} isDark={isDark}
                status={<span className="sr-only" data-testid={`${module.testId}-status`} aria-label={progressBadge?.accessible}>
                  {progressBadge?.compact ?? t("mindMemory.library.activityCount", "{{count}} activities", { count: activityCount }).replace("{{count}}", String(activityCount))}
                </span>} />
            );
          })}
        </section>
      </div>
    </main>
  );
}
