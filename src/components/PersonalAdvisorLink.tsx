import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Scale } from "lucide-react";
import { Link } from "react-router-dom";
import { useLanguage } from "@/i18n";
import { PERSONAL_ADVISOR_COPY, advisorLocale } from "@/lib/personalAdvisorCopy";
import type { AdvisorOverview } from "../../shared/personalAdvisor";

/** Shown only where the service is switched on. */
export function PersonalAdvisorLink() {
  const { language } = useLanguage();
  const { data } = useQuery<AdvisorOverview>({ queryKey: ["/api/advisor"], staleTime: 60_000, retry: false });
  if (!data?.enabled) return null;
  const copy = PERSONAL_ADVISOR_COPY[advisorLocale(language)];
  return (
    <Link
      to="/personal-advisor"
      data-testid="link-personal-advisor"
      className="vyva-tap mb-4 flex min-h-[80px] w-full items-center gap-3 rounded-[24px] border border-[#E8E2F0] bg-white px-4 py-3 text-left text-[#2A2438] shadow-[0_14px_34px_rgba(63,45,35,0.07)]"
    >
      <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-[#F1EAFB] text-[#6B21A8]"><Scale size={24} aria-hidden="true" /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-[18px] font-bold leading-tight">{copy.title}</span>
        <span className="mt-1 block text-[15px] leading-snug text-[#6B5173]">{copy.detail}</span>
      </span>
      <ChevronRight size={21} aria-hidden="true" className="shrink-0 text-[#6B21A8]" />
    </Link>
  );
}
