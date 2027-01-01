import {
  BellRing,
  BookOpen,
  Brain,
  ChevronRight,
  Heart,
  Mic,
  Users,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useLanguage } from "@/i18n";
import { HomeMasterActionControl, HomeMasterProfileControl, HomeMasterTopbar } from "@/components/HomeMasterTopControls";
import { VyvaIcon, type VyvaIconAccent } from "@/components/brand/VyvaIcon";
import { useHomeMasterTheme } from "@/hooks/useHomeMasterTheme";
import { ProfileMenu } from "@/components/ProfileMenu";
import { useModules } from "@/lib/modules";
import { modulesCopy } from "@/lib/modulesCopy";
import { EXTRAORDINARY_JOURNEYS_PATH, EXTRAORDINARY_JOURNEYS_PREVIEW_PATH, HomeExperiencesCarousel } from "./HomeExperiencesPreview";
import { useOptionalProfile } from "@/contexts/ProfileContext";
import { apiFetch } from "@/lib/queryClient";
import {
  CANONICAL_MENU_HEADER_CLASS,
  CANONICAL_MENU_ITEM_TITLE_CLASS,
} from "@/design/canonicalMenuTypography";

type MenuTile = {
  id: "health" | "brain" | "community" | "concierge" | "life-book";
  title: string;
  detail: string;
  titleKey: string;
  detailKey: string;
  path: string;
  icon: LucideIcon;
  iconAccent: VyvaIconAccent;
  iconBackground: string;
};

const MENU_TILES: MenuTile[] = [
  {
    id: "health",
    title: "My Health",
    detail: "Check-ins & medicines",
    titleKey: "home.master.cards.healthShortTitle",
    detailKey: "home.master.cards.healthDetailShort",
    path: "/health",
    icon: Heart,
    iconAccent: "pulse",
    iconBackground: "bg-[#ffe7ef]",
  },
  {
    id: "brain",
    title: "Brain Power",
    detail: "Memory, focus & calm",
    titleKey: "home.master.cards.mindMemoryShortTitle",
    detailKey: "home.master.cards.mindMemoryDetailShort",
    path: "/mind-memory",
    icon: Brain,
    iconAccent: "bridge",
    iconBackground: "bg-[#f1e7ff]",
  },
  {
    id: "community",
    title: "My Team",
    detail: "Experts & support",
    titleKey: "home.master.cards.communityShortTitle",
    detailKey: "home.master.cards.communityDetailShort",
    path: "/social-rooms/experts",
    icon: Users,
    iconAccent: "link",
    iconBackground: "bg-[#e4f1ff]",
  },
  {
    id: "concierge",
    title: "Concierge",
    detail: "Everyday help",
    titleKey: "home.master.cards.conciergeShortTitle",
    detailKey: "home.master.cards.conciergeDetailShort",
    path: "/concierge",
    icon: BellRing,
    iconAccent: "clapper",
    iconBackground: "bg-[#fff1c5]",
  },
];

export { MENU_TILES };

type MenuScreenProps = {
  backPath?: string;
  profilePath?: string;
  showExperiencesPreview?: boolean;
  tilePathOverrides?: Partial<Record<MenuTile["id"], string>>;
};

export default function MenuScreen({
  backPath = "/",
  profilePath = "/onboarding/profile/group/account",
  tilePathOverrides,
  showExperiencesPreview = false,
}: MenuScreenProps = {}) {
  const navigate = useNavigate();
  const { t, language } = useLanguage();
  const lifeBook = useModules()?.find((m) => m.key === "life_stories" && m.on && m.path);
  const [bookTitle, bookDetail] = [modulesCopy[language]?.modules.life_stories[0], modulesCopy[language]?.menuDetail];
  const profileId = useOptionalProfile()?.profile?.profileId;
  const [enabledProfile, setEnabledProfile] = useState<string | null>(null);
  useEffect(() => {
    if (showExperiencesPreview || !profileId) return;
    const controller = new AbortController();
    setEnabledProfile(null);
    void apiFetch("/api/extraordinary-journeys/availability", { signal: controller.signal })
      .then(async (reply) => reply.ok && (await reply.json()).enabled === true)
      .then((enabled) => {
        if (enabled && !controller.signal.aborted) setEnabledProfile(profileId);
      }).catch(() => undefined);
    return () => controller.abort();
  }, [profileId, showExperiencesPreview]);
  const showExperiences = showExperiencesPreview || Boolean(profileId && profileId === enabledProfile);
  const tiles: MenuTile[] = lifeBook && !showExperiences ? [...MENU_TILES, {
    id: "life-book", title: bookTitle, detail: bookDetail, titleKey: "", detailKey: "",
    path: lifeBook.path!, icon: BookOpen, iconAccent: "link", iconBackground: "bg-[#e6f6ec]",
  }] : MENU_TILES;
  const { isDark } = useHomeMasterTheme();
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);

  const navigateFromProfileMenu = (path: string) => {
    setProfileMenuOpen(false);
    navigate(path);
  };

  return (
    <main
      className={[
        "min-h-[calc(100svh-136px)]",
        isDark
          ? "bg-[radial-gradient(circle_at_50%_-10%,#21162A_0%,#160D1C_46%,#110914_100%)] text-[#F7F0FF]"
          : "vyva-light-surface text-[#241C30]",
      ].join(" ")}
      data-testid="menu-screen"
      data-theme={isDark ? "dark" : "light"}
    >
      <div
        className="mx-auto flex min-h-[calc(100svh-136px)] w-full max-w-[430px] flex-col px-6 pt-4 max-[359px]:px-4 sm:max-w-[680px] sm:px-7 lg:max-w-[900px] lg:!max-w-[880px]"
        data-testid="menu-shell"
      >
        <HomeMasterTopbar
          className="mb-6"
          testId="menu-topbar"
          compact
        >
          <HomeMasterProfileControl
            isDark={isDark}
            ariaLabel="Open my profile"
            testId="button-menu-profile"
            onClick={() => setProfileMenuOpen(true)}
            expanded={profileMenuOpen}
            controls={profileMenuOpen ? "menu-profile-menu" : undefined}
            compact
          />
          <div className="flex h-9 items-center justify-center sm:h-10">
            <h1 className={[CANONICAL_MENU_HEADER_CLASS, isDark ? "text-[#FFF8FF]" : "text-[var(--vyva-ink)]"].join(" ")}>
              {t("home.mode.menuLabel", "Menu")}
            </h1>
          </div>
          <HomeMasterActionControl
            isDark={isDark}
            icon={Mic}
            ariaLabel="Return to voice home"
            testId="button-menu-voice-home"
            onClick={() => navigate(backPath)}
            compact
          />
        </HomeMasterTopbar>
        {profileMenuOpen ? (
          <ProfileMenu
            source="menu"
            accountPath={profilePath}
            isDark={isDark}
            onClose={() => setProfileMenuOpen(false)}
            onNavigate={navigateFromProfileMenu}
            onMode={() => navigateFromProfileMenu(backPath)}
          />
        ) : null}

        <div className={showExperiences ? "md:flex md:flex-1 md:flex-col md:justify-center" : "md:flex md:flex-1 md:items-center"} data-testid="menu-grid-stage">
          <section
            className={[
              "grid w-full grid-cols-1 md:grid-cols-2 md:gap-5 max-md:divide-y max-md:rounded-[26px] max-md:border max-md:px-3.5",
              isDark
                ? "divide-white/15 border-white/15 max-md:bg-white/5"
                : "divide-[#f0ebf2] border-[#f2edf5] max-md:bg-white max-md:shadow-[0_6px_25px_#3e15520a]",
            ].join(" ")}
            aria-label={t("home.mode.menuLabel", "Menu")}
            data-testid="menu-tile-grid"
          >
            {tiles.map((tile) => {
              const Icon = tile.icon;
              const destination = tilePathOverrides?.[tile.id] ?? tile.path;
              const title = tile.titleKey ? t(tile.titleKey, tile.title) : tile.title;
              const detail = tile.detailKey ? t(tile.detailKey, tile.detail) : tile.detail;
              return (
                <button
                  key={tile.id}
                  type="button"
                  className={[
                    "vyva-tap group grid min-h-[92px] w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 py-3 text-left focus-visible:outline-offset-2 max-[359px]:gap-x-2 md:min-h-[136px] md:rounded-[26px] md:border md:px-4 lg:gap-x-4 lg:px-6",
                    isDark
                      ? "md:border-white/15 md:bg-white/5 hover:text-white"
                      : "hover:text-vyva-purple md:border-[#f2edf5] md:bg-white md:shadow-[0_6px_25px_#3e15520a]",
                  ].join(" ")}
                  data-testid={`menu-tile-${tile.id}`}
                  onClick={() => navigate(destination)}
                  aria-label={`${title}. ${detail}`}
                >
                  <span
                    className={[
                      "grid h-14 w-14 place-items-center rounded-[20px] max-[359px]:h-12 max-[359px]:w-12 lg:h-16 lg:w-16",
                      isDark ? "bg-[#3C2956]" : tile.iconBackground,
                    ].join(" ")}
                  >
                    <VyvaIcon icon={Icon} accent={tile.iconAccent} size={29} strokeWidth={2.55} tone="brand" />
                  </span>
                  <span className="vyva-home-master-fixed-type min-w-0">
                    <span data-testid={`menu-tile-${tile.id}-title`} className={`block whitespace-normal break-words ${CANONICAL_MENU_ITEM_TITLE_CLASS}`}>
                      {title}
                    </span>
                    <span
                      data-testid={`menu-tile-${tile.id}-detail`}
                      className={`mt-1.5 block break-words font-body text-[14px] font-medium leading-snug md:text-[15px] ${isDark ? "text-[#DCCFEF]" : "text-[#64566e]"}`}
                    >
                      {detail}
                    </span>
                  </span>
                  <ChevronRight
                    size={20}
                    strokeWidth={2.5}
                    className={isDark ? "text-[#DCCFEF]" : "text-[#8c789f] group-hover:text-vyva-purple"}
                    aria-hidden="true"
                  />
                </button>
              );
            })}
          </section>
          {showExperiences && (
            <HomeExperiencesCarousel
              isDark={isDark}
              lifeBookPath={lifeBook?.path ?? (showExperiencesPreview ? "/life-book" : undefined)}
              journeysPath={showExperiencesPreview ? EXTRAORDINARY_JOURNEYS_PREVIEW_PATH : EXTRAORDINARY_JOURNEYS_PATH}
            />
          )}
        </div>
      </div>
    </main>
  );
}
