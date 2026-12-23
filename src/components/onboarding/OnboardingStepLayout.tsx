import { useLanguage } from "@/i18n";
import type { ReactNode } from "react";
import { ArrowLeft, Sparkles } from "lucide-react";
import { OnboardingChrome } from "@/components/onboarding/OnboardingChrome";

type OnboardingStepAction = {
  testId: string;
  label: string;
  savingLabel?: string;
  isSaving?: boolean;
  disabled?: boolean;
  onClick: () => void;
};

type OnboardingStepLayoutProps = {
  children: ReactNode;
  action: OnboardingStepAction;
  back?: {
    testId: string;
    onClick: () => void;
  };
  contentClassName?: string;
  error?: {
    message: string | null;
    testId: string;
  };
  headerAlign?: "left" | "center";
  headerIcon?: ReactNode;
  step?: 1 | 2 | 3;
  stepLabel?: string;
  subtitle: string;
  title: ReactNode;
};

export function OnboardingStepLayout({
  children, action, back, contentClassName, error, headerAlign, headerIcon, step, stepLabel, subtitle, title,
}: OnboardingStepLayoutProps) {
  const { t } = useLanguage();
  return (
    <OnboardingChrome back={back && (
      <button aria-label={t("common.back")} data-testid={back.testId} onClick={back.onClick}>
        <ArrowLeft />
      </button>
    )}>
      {step && <div className="setup-progress">
        {stepLabel}
        {[1, 2, 3].map(n => <span key={n} aria-hidden="true" className={n <= step ? "filled" : ""} />)}
      </div>}
      <div className={headerAlign === "center" ? "text-center" : ""}>
        {headerIcon && <div className="setup-halo">{headerIcon}<Sparkles /></div>}
        <h1>{title}</h1>
        {subtitle && <p className="mt-3">{subtitle}</p>}
      </div>
      <div className={contentClassName}>{children}</div>
      {error?.message && <p role="alert" data-testid={error.testId} className="text-red-700">{error.message}</p>}
      <div className="setup-action mt-auto">
        <button className="setup-primary" data-testid={action.testId} onClick={action.onClick}
          disabled={action.disabled || action.isSaving}>
          {action.isSaving && action.savingLabel ? action.savingLabel : action.label}
        </button>
      </div>
    </OnboardingChrome>
  );
}
