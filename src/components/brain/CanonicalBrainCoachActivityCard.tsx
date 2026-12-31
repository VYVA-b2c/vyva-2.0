import { useId, type Ref } from "react";
import { ChevronRight, Clock3, Play, Sparkles } from "lucide-react";
import { VyvaIcon } from "@/components/brand/VyvaIcon";
import { CANONICAL_MENU_ITEM_TITLE_CLASS } from "@/design/canonicalMenuTypography";
import { getBrainCoachActivityDisplay, type BrainCoachActivityDefinition } from "@/games/brainCoachCatalog";
import { useHomeMasterTheme } from "@/hooks/useHomeMasterTheme";
import { useLanguage } from "@/i18n";
import { cn } from "@/lib/utils";
import { BRAIN_COACH_SHELL_CONTRACT } from "./brainCoachPresentation";

type ActivityCardProps = {
  lightOnly?: boolean;
  activity: BrainCoachActivityDefinition;
  title?: string;
  featured?: boolean;
  buttonRef?: Ref<HTMLButtonElement>;
  onClick: () => void;
};

export function CanonicalBrainCoachActivityCard({ activity, title, featured, buttonRef, onClick, lightOnly }: ActivityCardProps) {
  const { t } = useLanguage();
  const isDark = useHomeMasterTheme().isDark && !lightOnly;
  const copy = getBrainCoachActivityDisplay(activity, t);
  const descriptionId = useId();
  const testId = featured ? "memory-recommended-card" : activity.testId;

  return (
    <button
      type="button"
      onClick={onClick}
      ref={buttonRef}
      data-testid={testId}
      data-scene-kind="activity_card"
      data-card-variant={featured ? "featured" : "compact"}
      data-card-density="dense"
      data-vyva-card-layout="canonical-menu"
      data-container-contract={BRAIN_COACH_SHELL_CONTRACT.containerId}
      aria-label={title ?? copy.title}
      aria-describedby={[featured && `${descriptionId}-pick`, descriptionId, `${descriptionId}-detail`].filter(Boolean).join(" ")}
      className={cn(
        "vyva-tap group flex min-h-[78px] scroll-mt-24 scroll-mb-32 [@media(max-height:640px)]:min-h-[64px] [@media(max-height:640px)]:py-2 w-full min-w-0 items-center gap-3 rounded-[22px] border p-3 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vyva-purple sm:gap-4 sm:p-4",
        featured
          ? "min-h-[104px] [@media(max-height:640px)]:min-h-[86px] border-transparent bg-[#6B21A8] text-white shadow-[0_8px_20px_rgba(107,33,168,0.16)] hover:bg-[#5D1B96] md:col-span-2"
          : isDark
            ? "border-white/15 bg-white/[0.065] text-[#FFF8FF] hover:bg-white/10"
            : "border-[#E9E0F0] bg-white text-[#241C30] shadow-[0_4px_14px_rgba(54,35,78,0.05)] hover:border-[#BE9DDE]",
      )}
    >
      <span
        aria-hidden="true"
        data-vyva-icon-tile={activity.iconAccent}
        data-testid={`${testId}-icon`}
        className="grid size-[50px] shrink-0 place-items-center rounded-[17px] sm:size-14 [@media(max-height:640px)]:size-11"
        style={{ backgroundColor: featured ? "#FFFFFF" : activity.iconBg }}
      >
        <VyvaIcon icon={activity.icon} accent={activity.iconAccent} size={28} strokeWidth={2.4} tone="brand" />
      </span>
      <span className="min-w-0 flex-1">
        {featured && (
          <span id={`${descriptionId}-pick`} className="mb-1 flex items-center gap-1.5 text-[14px] font-bold leading-tight text-[#FFE7A3]">
            <Sparkles size={16} className="shrink-0 max-[360px]:hidden" aria-hidden="true" />
            {t("memory.recommendedToday", "Recommended today")}
          </span>
        )}
        <span data-testid={`${testId}-title`} className={cn("block [overflow-wrap:anywhere]", CANONICAL_MENU_ITEM_TITLE_CLASS, "leading-tight")}>
          {title ?? copy.title}
        </span>
        <span id={descriptionId} className={cn("mt-1 flex items-center gap-1.5 text-[15px] font-semibold leading-tight", featured ? "text-[#F3E8FF]" : isDark ? "text-[#DCCFEF]" : "text-[#695975]")}>
          <Clock3 size={15} aria-hidden="true" />
          {copy.duration}
        </span>
        <span id={`${descriptionId}-detail`} className="sr-only">{copy.description}</span>
      </span>
      {featured ? (
        <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full bg-white text-vyva-purple">
          <Play size={19} fill="currentColor" className="ml-0.5" />
        </span>
      ) : (
        <ChevronRight className={cn("shrink-0", isDark ? "text-[#DCCFEF]" : "text-vyva-purple")} size={21} strokeWidth={2.5} aria-hidden="true" />
      )}
    </button>
  );
}

export default CanonicalBrainCoachActivityCard;
