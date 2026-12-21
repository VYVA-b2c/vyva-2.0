import { MENU_GRID_CLASS, MENU_TILE_CLASS, MENU_ICON_CLASS, menuTileTheme, menuIconTheme } from "@/design/canonicalMenuLayout";
import {
  ArrowUpRight,
  BellRing,
  Brain,
  ChevronRight,
  Heart,
  Mic,
  Users,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useLanguage } from "@/i18n";
import { HomeMasterActionControl, HomeMasterProfileControl, HomeMasterTopbar } from "@/components/HomeMasterTopControls";
import { VyvaIcon, type VyvaIconAccent } from "@/components/brand/VyvaIcon";
import { useHomeMasterTheme } from "@/hooks/useHomeMasterTheme";
import { ProfileMenu } from "@/components/ProfileMenu";
import {
  CANONICAL_MENU_HEADER_CLASS,
  CANONICAL_MENU_ITEM_TITLE_CLASS,
} from "@/design/canonicalMenuTypography";

type MenuTile = {
  id: "health" | "brain" | "community" | "concierge";
  title: string;
  detail: string;
  titleKey: string;
  detailKey: string;
  path: string;
  icon: LucideIcon;
  iconAccent: VyvaIconAccent;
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
  },
];

export { MENU_TILES };

type MenuScreenProps = {
  backPath?: string;
  profilePath?: string;
  tilePathOverrides?: Partial<Record<MenuTile["id"], string>>;
};

export default function MenuScreen({
  backPath = "/",
  profilePath = "/onboarding/profile/group/account",
  tilePathOverrides,
}: MenuScreenProps = {}) {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const { isDark, toggleTheme } = useHomeMasterTheme();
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
          : "bg-[radial-gradient(circle_at_50%_0%,#F4EAFB_0%,#FFF9F3_72%)] text-[#241C30]",
      ].join(" ")}
      data-testid="menu-screen"
      data-theme={isDark ? "dark" : "light"}
    >
      <div
        className="mx-auto flex min-h-[calc(100svh-136px)] w-full max-w-[430px] flex-col px-6 pt-8 sm:max-w-[680px] sm:px-7 lg:max-w-[900px] lg:!max-w-[880px]"
        data-testid="menu-shell"
      >
        <HomeMasterTopbar
          className="mb-5 sm:mb-7 md:mb-0"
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
            <h1 className={["sr-only md:not-sr-only", CANONICAL_MENU_HEADER_CLASS, isDark ? "md:text-[#FFF8FF]" : "md:text-[var(--vyva-ink)]"].join(" ")}>
              Menu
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
            onTheme={toggleTheme}
          />
        ) : null}

        <div className="mt-7" data-testid="menu-grid-stage">
          <section className={MENU_GRID_CLASS} aria-label="VYVA main menu" data-testid="menu-tile-grid">
            {MENU_TILES.map((tile) => {
              const Icon = tile.icon;
              const destination = tilePathOverrides?.[tile.id] ?? tile.path;
              const title = t(tile.titleKey, tile.title);
              const detail = t(tile.detailKey, tile.detail);
              return (
                <button
                  key={tile.id}
                  type="button"
                  className={[
                    MENU_TILE_CLASS,
                    menuTileTheme(isDark),
                  ].join(" ")}
                  data-testid={`menu-tile-${tile.id}`}
                  onClick={() => navigate(destination)}
                  aria-label={`${title}. ${detail}`}
                >
                  <span
                    className={[
                      MENU_ICON_CLASS,
                      menuIconTheme(isDark),
                    ].join(" ")}
                  >
                    <VyvaIcon icon={Icon} accent={tile.iconAccent} size={29} strokeWidth={2.55} tone="brand" />
                  </span>
                  <span className="vyva-home-master-fixed-type min-w-0 self-center md:self-start">
                    <span data-testid={`menu-tile-${tile.id}-title`} className={`block whitespace-normal break-words ${CANONICAL_MENU_ITEM_TITLE_CLASS}`}>
                      {title}
                    </span>
                    <span
                      data-testid={`menu-tile-${tile.id}-detail-text`}
                      className="sr-only"
                    >
                      {detail}
                    </span>
                    <span data-testid={`menu-tile-${tile.id}-detail`} className="sr-only">
                      {detail}
                    </span>
                  </span>
                  <span className="hidden opacity-70 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100 md:col-start-3 md:row-start-2 md:block md:self-end md:justify-self-end">
                    <ArrowUpRight
                      size={20}
                      strokeWidth={2.35}
                      className={isDark ? "text-[#DCCFEF]" : "text-[#B6AAB8]"}
                      aria-hidden="true"
                    />
                  </span>
                  <ChevronRight
                    size={20}
                    strokeWidth={2.5}
                    className={["flex-shrink-0 md:hidden", isDark ? "text-[#DCCFEF]" : "text-vyva-purple"].join(" ")}
                    aria-hidden="true"
                  />
                </button>
              );
            })}
          </section>
        </div>
      </div>
    </main>
  );
}
