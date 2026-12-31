import { ArrowRight, Check, ChevronDown, RotateCcw, Star, X } from "lucide-react";
import {
  BRAIN_COACH_COMPLETION_SHELL_CONTRACT,
  getBrainCoachPresentationAttributes,
} from "@/components/brain/brainCoachPresentation";
import { useHomeMasterTheme } from "@/hooks/useHomeMasterTheme";
import { useLanguage } from "@/i18n";
import { cn } from "@/lib/utils";

function CompletionMark() {
  return (
    <div aria-hidden="true" className="relative mx-auto grid h-16 w-28 place-items-center">
      <span className="grid size-16 place-items-center rounded-full bg-[#F3E8FF] text-[#6B21A8]">
        <Check size={36} strokeWidth={3.5} />
      </span>
      <Star className="absolute right-2 top-0 rotate-12 fill-[#FFD66A] text-[#CA820C]" size={22} />
      <Star className="absolute bottom-2 left-2 -rotate-12 fill-[#FFD66A] text-[#CA820C]" size={16} />
    </div>
  );
}

export default function BrainGameCompletionDialog({
  gameName = null,
  showCompletionMark = true,
  title,
  summary = null,
  metrics = [],
  highlightCount = 1,
  details = null,
  notice = null,
  continueLabel = null,
  continueTestId = null,
  continueHint = null,
  nextLevelLabel = null,
  nextLevelDisplayLabel = null,
  stayLabel = null,
  replayLabel = null,
  anotherLabel = null,
  assessmentReturnLabel = null,
  assessmentReturnHint = null,
  onContinue = null,
  onNextLevel = null,
  onStay = null,
  onReplay = null,
  onAnother = null,
  onAssessmentReturn = null,
  onClose = null,
  closeLabel = "Close",
  appearance = "theme",
  disabled = false,
  className = "",
  embedded = false,
}) {
  const { isDark } = useHomeMasterTheme();
  const { t } = useLanguage();
  const dark = appearance === "theme" && isDark;
  const results = metrics.filter(Boolean);
  const highlights = results.slice(0, highlightCount);
  const breakdown = results.slice(highlightCount);
  const hasNextLevel = Boolean(onNextLevel && nextLevelLabel);
  const actions = [
    { label: assessmentReturnLabel, hint: assessmentReturnHint, onClick: onAssessmentReturn },
    hasNextLevel
      ? { label: nextLevelDisplayLabel ?? nextLevelLabel, ariaLabel: nextLevelLabel, onClick: onNextLevel }
      : { label: continueLabel, hint: continueHint, onClick: onContinue },
    { label: stayLabel, onClick: onStay },
    { label: replayLabel, onClick: onReplay, replay: true },
    { label: anotherLabel, onClick: onAnother },
  ].filter(action => action.onClick && action.label);
  const [primary, ...secondary] = actions;
  const PrimaryIcon = primary?.replay ? RotateCcw : ArrowRight;
  const accent = dark ? "text-[#E2C6FF]" : "text-[#6B21A8]";
  const muted = dark ? "text-[#E1D6EF]" : "text-[#5B4A61]";
  const hasDetails = breakdown.length > 0 || details || (highlights.length > 0 && summary);

  return (
    <div
      className={cn(
        embedded ? "w-full py-4" : "fixed inset-0 z-50 flex overflow-y-auto overscroll-contain p-3 backdrop-blur-[4px] sm:p-6",
        !embedded && (dark ? "bg-black/60" : "bg-[rgba(48,27,64,0.32)]"),
        className,
      )}
      role={embedded ? "region" : "dialog"}
      aria-modal={embedded ? undefined : "true"}
      aria-labelledby="brain-game-completion-title"
      {...getBrainCoachPresentationAttributes({
        approvedFrame: "brain_coach.activity_session.completion",
        presentationId: "brain_coach.activity_session.completion.touch",
        sceneId: "brain_coach.activity_session.completion",
        state: "complete",
        sceneKind: "completion_dialog",
        sceneLayout: "modal_actions",
        shellContract: BRAIN_COACH_COMPLETION_SHELL_CONTRACT,
      })}
    >
      <div className={cn(
        "relative m-auto w-full max-w-[460px] rounded-[28px] border p-5 text-center shadow-[0_16px_50px_rgba(54,28,76,0.14)] [overflow-wrap:anywhere] sm:p-7",
        dark ? "border-white/15 bg-[#21162D] text-[#F7F0FF]" : "border-[#E7D8F3] bg-white text-[#2B2233]",
      )}>
        {onClose && (
          <button type="button" onClick={onClose} disabled={disabled} aria-label={closeLabel}
            className={cn("absolute right-3 top-3 grid size-11 place-items-center rounded-full disabled:opacity-60", muted, dark ? "bg-white/10" : "bg-[#F7F3FA]")}>
            <X size={21} />
          </button>
        )}
        {showCompletionMark && <CompletionMark />}
        {gameName && <p className={cn("mt-3 text-[16px] font-bold leading-tight", muted)}>{gameName}</p>}
        <h2 id="brain-game-completion-title" className="mt-1 text-balance font-display text-[28px] font-semibold leading-tight text-inherit sm:text-[32px]">
          {title}
        </h2>
        {highlights.length ? (
          <dl className={cn("mt-4 grid rounded-[20px] py-4", highlights.length > 1 && "grid-cols-2 divide-x", dark ? "divide-white/20 bg-white/[0.08]" : "divide-[#D8C7F3] bg-[#F7F0FF]")}>
            {highlights.map(item => (
              <div key={item.label} className="flex min-w-0 flex-col-reverse justify-end gap-1 px-2">
                <dt className={cn("text-[17px] font-semibold leading-tight", muted)}>{item.label}</dt>
                <dd className={cn("font-extrabold leading-none tabular-nums", accent, highlights.length > 1 ? "text-[32px]" : "text-[44px]")}>{item.value}</dd>
              </div>
            ))}
          </dl>
        ) : summary && <p className={cn("mt-3 text-balance text-lg leading-snug", muted)}>{summary}</p>}
        {notice && <p role="status" className="mt-3 rounded-2xl bg-[#FFF5DF] p-3 font-semibold text-[#92400E]">{notice}</p>}
        {primary && (
          <button type="button" data-testid={continueTestId} onClick={primary.onClick} disabled={disabled} aria-label={primary.ariaLabel}
            className="mt-5 flex min-h-[58px] w-full items-center justify-center gap-2 rounded-full bg-[#6B21A8] px-4 py-3 text-[20px] font-extrabold leading-tight text-white active:scale-[0.99] disabled:opacity-60">
            <span>{primary.label}</span>
            <PrimaryIcon aria-hidden="true" className="shrink-0" size={22} />
            {primary.hint && <span className="sr-only">{primary.hint}</span>}
          </button>
        )}
        {secondary.length > 0 && (
          <div className="mt-2 flex flex-wrap justify-center gap-x-2 gap-y-1">
            {secondary.map(action => (
              <button type="button" key={action.label} onClick={action.onClick} disabled={disabled} aria-label={action.ariaLabel}
                className={cn("min-h-12 flex-auto rounded-full px-3 py-2 text-[17px] font-bold leading-tight disabled:opacity-60", accent, dark ? "hover:bg-white/10" : "hover:bg-[#F7F0FF]")}>
                {action.label}
                {action.hint && <span className="sr-only">{action.hint}</span>}
              </button>
            ))}
          </div>
        )}
        {hasDetails && (
          <details className={cn("group mt-2 border-t text-left", dark ? "border-white/15" : "border-[#EDE5F3]")}>
            <summary className={cn("flex min-h-12 cursor-pointer list-none items-center justify-center gap-2 pt-1 text-base font-semibold [&::-webkit-details-marker]:hidden", muted)}>
              {t("brainGames.resultActions.details", "Round details")}
              <ChevronDown size={18} aria-hidden="true" className="group-open:rotate-180" />
            </summary>
            {breakdown.length > 0 && (
              <dl className="mb-3 space-y-2">
                {breakdown.map(item => (
                  <div key={item.label} className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <dt className={muted}>{item.label}</dt>
                    <dd className="font-bold tabular-nums">{item.value}</dd>
                  </div>
                ))}
              </dl>
            )}
            {summary && highlights.length > 0 && <p className={cn("mb-3 text-base leading-snug", muted)}>{summary}</p>}
            {details}
          </details>
        )}
      </div>
    </div>
  );
}
