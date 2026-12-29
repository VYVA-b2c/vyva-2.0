import { CheckCircle2, ChevronRight, type LucideIcon } from "lucide-react";
import { VyvaIcon } from "@/components/brand/VyvaIcon";
import type { ProfileGroupStatus } from "@/lib/profileGroups";

const colors: Record<string, string> = {
  health: "bg-[#FFE6EF]", medication: "bg-[#FFF2CC]", medications: "bg-[#FFF2CC]",
  emergency: "bg-[#FFE7DE]", "care-team": "bg-[#E3F0FF]", providers: "bg-[#DDF7F0]",
  contact: "bg-[#E3F0FF]", gp: "bg-[#E3F0FF]", allergies: "bg-[#FFF2CC]",
  diet: "bg-[#DDF7F0]", devices: "bg-[#E3F0FF]", cognitive: "bg-[#DDF7F0]", hobbies: "bg-[#FFF2CC]",
};

export const profileListClass = "overflow-hidden rounded-[24px] border border-[var(--hm-profile-border)] bg-[var(--hm-profile-surface)] shadow-[0_8px_24px_rgba(53,28,87,0.055)]";

type ProfileRowProps = {
  item: { id: string; title: string; icon: LucideIcon; description?: string };
  testId: string;
  status?: ProfileGroupStatus;
  subtitle?: string;
  compact?: boolean;
  onClick: () => void;
};

export function ProfileRow({ item, testId, status, subtitle, compact, onClick }: ProfileRowProps) {
  const hint = status === "complete" ? "Complete" : status === "optional" ? "Optional" : "Add details";
  return (
    <button type="button" onClick={onClick} data-testid={testId}
      className={`flex w-full items-center gap-3 border-[var(--hm-profile-border)] px-3 text-left text-[var(--hm-profile-text)] transition-colors [&+button]:border-t hover:bg-[var(--hm-profile-surface-subtle)] focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-vyva-purple/30 sm:px-5 ${compact ? "min-h-[59px] py-2" : "min-h-[80px] py-3.5"}`}>
      <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-[15px] ${colors[item.id] ?? "bg-[#F1E8FF]"}`}>
        <VyvaIcon icon={item.icon} size={22} strokeWidth={2.25} tone="brand" />
      </span>
      <span className="min-w-0 flex-1">
        <strong className="block text-[17px] font-bold leading-tight">{item.title}</strong>
        {subtitle && <span className="mt-1 block text-[15px] leading-snug opacity-80 [overflow-wrap:anywhere]">{subtitle}</span>}
        {!subtitle && item.description && <span className="sr-only"> {item.description}</span>}
        {status && <span className={compact ? "sr-only" : "mt-1 flex items-center gap-1.5 text-[14px] font-semibold leading-tight opacity-75"}>
          {status === "complete" && !compact && <CheckCircle2 size={16} aria-hidden="true" />}
          {hint}
        </span>}
      </span>
      {compact && status === "complete" && <CheckCircle2 size={18} className="shrink-0 text-emerald-500" aria-hidden="true" />}
      <ChevronRight className="shrink-0 opacity-60" size={18} aria-hidden="true" />
    </button>
  );
}
