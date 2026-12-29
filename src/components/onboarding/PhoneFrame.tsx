import { ArrowLeft, LayoutGrid, Mic } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { VyvaIcon } from "@/components/brand/VyvaIcon";
import { OnboardingCompanionModeChip } from "@/components/onboarding/OnboardingCompanionModeChip";
import { useHomeMasterTheme } from "@/hooks/useHomeMasterTheme";
import { useToastSurface } from "@/hooks/useToastSurface";
import { useOnboardingAgent } from "@/components/onboarding/useOnboardingAgent";

interface PhoneFrameProps {
  layout?: "phone" | "page" | "settings";
  children: ReactNode;
  className?: string;
  subtitle?: string;
  showBack?: boolean;
  onBack?: () => void;
  showAllSections?: boolean;
  onAllSections?: () => void;
  showCompanionMode?: boolean;
  rightAction?: ReactNode;
  /** Optional Home Master destination used by top-level profile pages. */
  homeMasterBackPath?: string;
}

export function PhoneFrame({
  layout = "phone",
  children,
  className = "",
  subtitle,
  showBack = false,
  onBack,
  showAllSections = false,
  onAllSections,
  showCompanionMode = true,
  rightAction,
  homeMasterBackPath,
}: PhoneFrameProps) {
  const hasTopBar = Boolean(subtitle || showBack || showAllSections);
  const isHomeMasterProfilePreview =
    typeof window !== "undefined" &&
    window.location.pathname.startsWith("/dev/home-master/profile/");
  const isStandaloneConditionsPreview =
    typeof window !== "undefined" &&
    window.location.pathname === "/dev/profile-conditions";
  const isCanonicalProfilePage = typeof window !== "undefined" && (
    isHomeMasterProfilePreview ||
    isStandaloneConditionsPreview ||
    window.location.pathname.startsWith("/onboarding/profile/") ||
    window.location.pathname.startsWith("/dev/profile-overview/section/")
  );
  const pageLayout = layout !== "phone" || isCanonicalProfilePage;
  const shouldShowCompanionMode = showCompanionMode && !isCanonicalProfilePage;
  const shouldShowAllSections = showAllSections && !isCanonicalProfilePage;
  const toastSurfaceRef = useToastSurface<HTMLDivElement>();
  const { t } = useTranslation();
  const { isDark } = useHomeMasterTheme();
  const { runPrimaryVoiceAction, primaryVoiceActionId } = useOnboardingAgent();
  const profileTheme = isCanonicalProfilePage || layout === "settings" ? (isDark ? "dark" : "light") : undefined;
  const handleBack = () => {
    if (isStandaloneConditionsPreview) {
      window.history.pushState({}, "", "/dev/profile-overview/group/health");
      window.dispatchEvent(new PopStateEvent("popstate"));
      return;
    }
    if (typeof window !== "undefined" && window.location.pathname.startsWith("/dev/profile-overview/section/")) {
      const sectionId = window.location.pathname.split("/").pop() ?? "";
      const previewSearch = window.location.search;
      const groupBySection: Record<string, string> = {
        basics: "account", address: "account", health: "health", conditions: "health",
        allergies: "health", diet: "health", devices: "health", medications: "medication",
        emergency: "emergency", cognitive: "preferences", hobbies: "preferences",
        "care-team": "care-team", gp: "providers", providers: "providers",
      };
      window.history.pushState({}, "", `/dev/profile-overview/group/${groupBySection[sectionId] ?? "account"}${previewSearch}`);
      window.dispatchEvent(new PopStateEvent("popstate"));
      return;
    }
    if (isHomeMasterProfilePreview && homeMasterBackPath) {
      window.history.pushState({}, "", homeMasterBackPath);
      window.dispatchEvent(new PopStateEvent("popstate"));
      return;
    }
    onBack?.();
  };

  return (
    <div
      ref={toastSurfaceRef}
      data-testid="phone-frame"
      data-home-master-profile-frame={isCanonicalProfilePage ? "true" : undefined}
      data-home-master-theme={profileTheme}
      className={`home-master-profile-frame relative mx-auto w-full ${pageLayout ? "max-w-[920px] min-h-[100svh]" : "max-h-[calc(100dvh-1rem)] max-w-[410px] overflow-x-hidden overflow-y-auto rounded-[36px] border shadow-[0_28px_70px_rgba(91,33,182,0.14)] sm:max-w-[620px] md:max-w-[780px] lg:max-w-[920px]"} ${className}`}
      style={pageLayout ? undefined : { minHeight: 620 }}
    >
      {!pageLayout ? <div className="home-master-profile-top-gradient pointer-events-none absolute inset-x-0 top-0 h-[150px]" /> : null}
      <div className={pageLayout ? "relative px-4 pt-4 pb-6 sm:px-7 md:px-8" : "relative px-5 pt-4 pb-5 sm:px-7 md:px-8 md:pb-8"}>
        {!pageLayout ? <div className="home-master-profile-handle mx-auto h-1.5 w-[72px] rounded-full" /> : null}

        {hasTopBar ? (
          <div className={pageLayout ? "flex items-center gap-2" : "mt-5 flex items-center gap-3"}>
            {showBack ? (
              <button
                type="button"
                onClick={handleBack}
                aria-label={t("common.back", "Back")}
                data-testid="button-phone-frame-back"
                className="home-master-profile-control inline-flex h-11 w-11 items-center justify-center rounded-full border text-vyva-purple shadow-[0_8px_18px_rgba(91,33,182,0.12)]"
              >
                <VyvaIcon icon={ArrowLeft} size={20} tone={profileTheme === "dark" ? "inverse" : "brand"} />
              </button>
            ) : (
              <div className="h-11 w-11 flex-shrink-0" aria-hidden="true" />
            )}

            <div className="min-w-0 flex-1 text-center">
              {subtitle ? (
                pageLayout ? <h1 className="home-master-profile-subtitle font-display text-[21px] sm:text-[24px] font-semibold leading-tight break-words">{subtitle}</h1> : <p className="home-master-profile-subtitle truncate font-body text-[17px] font-extrabold">{subtitle}</p>
              ) : null}
            </div>

            {shouldShowAllSections ? (
              <button
                type="button"
                onClick={onAllSections}
                className="home-master-profile-control inline-flex h-11 items-center gap-2 rounded-full border px-4 text-[14px] font-extrabold text-vyva-purple shadow-[0_8px_18px_rgba(91,33,182,0.12)]"
              >
                <VyvaIcon icon={LayoutGrid} size={16} />
                All
              </button>
            ) : isCanonicalProfilePage && primaryVoiceActionId ? (
              <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center">
                <button
                  type="button"
                  onClick={runPrimaryVoiceAction}
                  aria-label="Add information by voice"
                  data-testid="button-profile-header-voice"
                  className="home-master-profile-voice-trigger vyva-tap relative grid h-10 !min-h-10 w-10 shrink-0 place-items-center rounded-full border border-white/70 bg-vyva-purple text-white shadow-[0_14px_30px_rgba(124,58,237,0.22)] transition-colors duration-150"
                >
                  <VyvaIcon icon={Mic} size={17} strokeWidth={2.45} tone="inverse" />
                </button>
              </div>
            ) : isCanonicalProfilePage ? (
              <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center">
                <a
                  href={isHomeMasterProfilePreview || isStandaloneConditionsPreview ? "/dev/home-master" : "/"}
                  aria-label="Return to VYVA voice mode"
                  data-testid="button-profile-header-voice"
                  className="home-master-profile-voice-trigger vyva-tap relative grid h-10 !min-h-10 w-10 shrink-0 place-items-center rounded-full border border-white/70 bg-vyva-purple text-white shadow-[0_14px_30px_rgba(124,58,237,0.22)] transition-colors duration-150"
                >
                  <VyvaIcon icon={Mic} size={17} strokeWidth={2.45} tone="inverse" />
                </a>
              </div>
            ) : rightAction ? (
              <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center">
                {rightAction}
              </div>
            ) : (
              <div className="h-11 w-11 flex-shrink-0" aria-hidden="true" />
            )}
          </div>
        ) : null}

        {shouldShowCompanionMode ? (
          <OnboardingCompanionModeChip
            compact={pageLayout}
            compactLabel={t("profile.overview.companionMode.compactLabel", "VYVA mode")}
            voiceLabel={t("profile.overview.companionMode.voiceLabel", "Voice")}
            voiceDescription={t(
              "profile.overview.companionMode.voiceDescription",
              "VYVA can talk you through this page."
            )}
            tactileLabel={layout === "settings" ? t("home.profileMenu.touch", "Touch") : t("profile.overview.companionMode.tactileLabel", "Tactile")}
            tactileDescription={t(
              "profile.overview.companionMode.tactileDescription",
              "Use touch or keyboard controls quietly."
            )}
            accessibleLabel={t(
              "profile.overview.companionMode.accessibleLabel",
              "Choose voice or tactile help for profile setup"
            )}
            statusLabels={{
              idle: t("profile.overview.companionMode.status.idle", "Ready"),
              listening: t(
                "profile.overview.companionMode.status.listening",
                "Listening"
              ),
              speaking: t(
                "profile.overview.companionMode.status.speaking",
                "Speaking"
              ),
              thinking: t(
                "profile.overview.companionMode.status.thinking",
                "Thinking"
              ),
              error: t(
                "profile.overview.companionMode.status.error",
                "Needs attention"
              ),
            }}
          />
        ) : null}

        <div className={hasTopBar ? "mt-4" : "mt-3"}>{children}</div>
      </div>
    </div>
  );
}
