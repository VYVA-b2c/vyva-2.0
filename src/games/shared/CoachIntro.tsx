import { Play } from "lucide-react";
import type { ReactNode } from "react";
import { useLanguage } from "@/i18n";

export const coachActionClass = "inline-flex min-h-[60px] w-full items-center justify-center gap-3 rounded-full bg-[#6B21A8] px-4 py-3 text-[21px] font-extrabold leading-tight text-white active:scale-[0.99] disabled:opacity-50";

type IntroProps = {
  title?: string;
  level?: number;
  children: ReactNode;
  action: string;
  onStart: () => void;
  notice?: string;
  secondary?: ReactNode;
  testId?: string;
  startTestId?: string;
};

export function CoachIntro({ title, level, children, action, onStart, notice, secondary, testId, startTestId }: IntroProps) {
  const { t } = useLanguage();
  return (
    <section data-testid={testId} className="mx-auto w-full max-w-[500px] rounded-[26px] border border-[#E7D8F3] bg-white p-4 text-left text-[#2B2233] shadow-vyva-card sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-[25px] font-semibold leading-tight sm:text-[28px]">
          {title ?? t("common.howToPlay", "How to play")}
        </h2>
        {level != null && (
          <span className="rounded-full bg-[#FEF3C7] px-3 py-1 text-[15px] font-bold text-[#92400E]">
            {t("common.level", "Level")} {level}
          </span>
        )}
      </div>
      <div className="space-y-3">{children}</div>
      {notice && <p role="status" className="mt-3 text-center text-base font-semibold text-[#92400E]">{notice}</p>}
      <button type="button" className={coachActionClass + " mt-4"} data-testid={startTestId} onClick={onStart}>
        <Play aria-hidden="true" size={23} fill="currentColor" />
        {action}
      </button>
      {secondary}
    </section>
  );
}

export function CoachCue({ icon, children, gold = false }: { icon: ReactNode; children: ReactNode; gold?: boolean }) {
  return (
    <div className={`flex items-center gap-3 rounded-[20px] p-3 sm:gap-4 sm:p-4 ${gold ? "bg-[#FFF5DF]" : "bg-[#F3E8FF]"}`}>
      <span aria-hidden="true" className={`grid size-14 shrink-0 place-items-center rounded-2xl bg-white text-[27px] font-extrabold ${gold ? "text-[#92400E]" : "text-[#6B21A8]"}`}>
        {icon}
      </span>
      <p className="min-w-0 text-balance text-[19px] font-extrabold leading-tight sm:text-[22px]">{children}</p>
    </div>
  );
}
