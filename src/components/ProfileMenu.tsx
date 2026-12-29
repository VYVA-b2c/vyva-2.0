import { MemoryAccess, memoriesPath } from "@/components/MemoryAccess";
import { Bookmark, ALargeSmall, ArrowRight, ChevronRight, Hand, Heart, Mic, Pill, Settings, ShieldCheck, Stethoscope, UserRound, Users, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { VyvaIcon } from "@/components/brand/VyvaIcon";
import { useReadableTextSize } from "@/hooks/useReadableTextSize";

type ProfileMenuProps = {
  source: "home" | "menu";
  accountPath?: string;
  initial?: string;
  isDark: boolean;
  voiceMode?: boolean;
  onClose: () => void;
  onNavigate: (path: string) => void;
  onMode: () => void;
};

export function ProfileMenu({
  source, accountPath = "/onboarding/profile/group/account", initial,
  isDark, voiceMode, onClose, onNavigate, onMode,
}: ProfileMenuProps) {
  const { t } = useTranslation();
  const { isLarge, toggleSize } = useReadableTextSize();
  const title = t("home.profileMenu.title", "My profile");
  const close = t("home.profileMenu.close", "Close profile menu");
  const id = source + "-profile-menu";
  const prefix = "button-" + source + "-profile-";
  const links = [
    { key: "account", label: t("home.profileMenu.account", "Account details"), detail: t("home.profileMenu.accountDetail", "Name, phone, language"), icon: UserRound, accent: "id", color: "bg-[#F1E8FF]" },
    { key: "health", label: t("home.profileMenu.health", "Health profile"), detail: t("home.profileMenu.healthDetail", "Conditions and basics"), icon: Heart, accent: "pulse", color: "bg-[#FFE6EF]" },
    { key: "medications", label: t("home.profileMenu.medications", "My Medication"), detail: t("home.profileMenu.medicationsDetail", "Current medications"), icon: Pill, accent: "divider", color: "bg-[#FFF2CC]" },
    { key: "emergency", label: t("home.profileMenu.emergency", "Emergency contact"), detail: t("home.profileMenu.emergencyDetail", "Who to call if needed"), icon: ShieldCheck, accent: "check", color: "bg-[#FFE7DE]" },
    { key: "care-team", label: t("home.profileMenu.careTeam", "Care team"), detail: t("home.profileMenu.careTeamDetail", "Family and contacts"), icon: Users, accent: "link", color: "bg-[#E3F0FF]" },
    { key: "providers", label: t("home.profileMenu.providers", "Doctors & providers"), detail: t("home.profileMenu.providersDetail", "Clinics and trusted help"), icon: Stethoscope, accent: "scope", color: "bg-[#DDF7F0]" },
  ] as const;
  const actions = [
    { key: "text-size", label: t("home.profileMenu.textSize", "Text size"), icon: ALargeSmall, action: toggleSize,
      target: isLarge ? t("home.profileMenu.normal", "Normal") : t("home.profileMenu.large", "Large") },
    { key: "settings", label: t("settings.home.title", "Settings"), icon: Settings, action: () => onNavigate("/settings"), target: null },
    { key: "mode", label: t("home.profileMenu.mode", "Mode"), icon: voiceMode ? Hand : Mic, action: onMode,
      target: voiceMode ? t("home.profileMenu.touch", "Touch") : t("home.profileMenu.voice", "Voice") },
  ];

  return (
    <div className="fixed inset-0 z-[80] grid place-items-center" data-testid={id + "-layer"}>
      <button type="button" data-testid={prefix + "menu-backdrop"} tabIndex={-1}
        className="absolute inset-0 cursor-default bg-[#201035]/35 backdrop-blur-[3px] md:backdrop-blur-[3px]"
        aria-label={close} onClick={onClose} />
      <section id={id} role="dialog" aria-modal="true" aria-label={title} data-testid={id}
        onKeyDown={(event) => { if (event.key === "Escape") onClose(); }}
        className={`relative max-h-[calc(100svh-32px)] w-[calc(100vw-28px)] max-w-[368px] overflow-y-auto overscroll-contain rounded-[28px] border p-3 text-left shadow-2xl md:absolute md:top-1/2 md:max-w-[720px] md:-translate-y-1/2 md:p-5 ${isDark ? "border-white/10 bg-[#1D1030] text-[#FFF8FF]" : "border-white bg-white text-[#261C35]"}`}>
        <div className="flex items-center justify-between gap-2 pb-2 pl-2">
          <button type="button" data-testid={prefix + "overview"} onClick={() => onNavigate("/onboarding/profile")}
            className="flex min-h-11 items-center gap-2.5 rounded-xl font-display text-[23px] font-semibold">
            <span className="grid h-10 w-10 place-items-center rounded-full bg-vyva-purple text-xl text-white" aria-hidden="true">
              {initial || <UserRound size={22} />}
            </span>
            {title}<ChevronRight size={19} aria-hidden="true" />
          </button>
          <button type="button" autoFocus aria-label={close} data-testid={prefix + "menu-close"} onClick={onClose}
            className={`grid h-11 w-11 place-items-center rounded-full ${isDark ? "bg-white/10" : "bg-[#F7F2FB] text-vyva-purple"}`}>
            <X size={21} aria-hidden="true" />
          </button>
        </div>
        <div className="grid md:grid-cols-2 md:gap-x-5" data-testid={id + "-links"}>
          <MemoryAccess>
            {(label, detail) => (
              <button type="button" data-testid={prefix + "memories"} onClick={() => onNavigate(memoriesPath)}
                className={`mb-1 flex min-h-[64px] items-center gap-3 rounded-[18px] px-3 py-3 text-left md:col-span-2 ${isDark ? "bg-[#36224E] text-[#F4E9FF]" : "bg-[#F6EFFF] text-[#57208D]"}`}>
                <Bookmark size={23} className="shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block font-display text-[18px] font-semibold leading-tight">{label}</span>
                  <span className="mt-1 block text-[16px] leading-snug">{detail}</span>
                </span>
                <ChevronRight size={20} className="shrink-0" aria-hidden="true" />
              </button>
            )}
          </MemoryAccess>
          {links.map(({ key, label, detail, icon, accent, color }) => (
            <button type="button" key={key} data-testid={prefix + key}
              onClick={() => onNavigate(key === "account" ? accountPath : "/onboarding/profile/" + key)}
              className={`flex min-h-[56px] items-center gap-3 border-t px-2 py-2 text-left md:min-h-[72px] ${isDark ? "border-white/10 hover:bg-white/5" : "border-[#F0E8F5] hover:bg-[#FCF8FF]"}`}>
              <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-[14px] ${color}`}>
                <VyvaIcon icon={icon} accent={accent} size={21} strokeWidth={2.35} tone="brand" />
              </span>
              <span className="min-w-0 flex-1 font-display text-[18px] font-semibold leading-tight">{label}<span className="sr-only"> {detail}</span></span>
              <ChevronRight className="shrink-0 opacity-60" size={18} aria-hidden="true" />
            </button>
          ))}
        </div>
        <div className="mt-2 grid grid-cols-3 gap-2" role="group" aria-label={t("home.profileMenu.display", "Display preferences")}>
          {actions.map(({ key, label, icon: Icon, action, target }) => (
            <button type="button" key={key} data-testid={prefix + key} onClick={action}
              className={`flex min-h-[80px] flex-col items-center justify-center gap-1 rounded-[18px] px-1 py-2 text-center text-[14px] font-bold leading-tight ${isDark ? "bg-[#36224E] text-[#F4E9FF]" : "bg-[#F6EFFF] text-[#57208D]"}`}>
              <Icon size={20} aria-hidden="true" />
              {label}
              {target && <span className="flex items-center gap-1 text-[13px]"><ArrowRight size={14} aria-hidden="true" />{target}</span>}
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
