import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HOME_MASTER_THEME_STORAGE_KEY } from "@/hooks/useHomeMasterTheme";
import { setLanguage } from "@/i18n";
import MenuScreen, { MENU_TILES } from "./MenuScreen";

// Drag and layout are covered in Chromium. jsdom has no slide geometry.
vi.mock("embla-carousel-react", () => ({ default: () => [() => {}, undefined] }));

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location-probe">{location.pathname}</div>;
}

function renderMenu(props?: ComponentProps<typeof MenuScreen>) {
  return render(
    <MemoryRouter initialEntries={["/menu"]}>
      <Routes>
        <Route path="/menu" element={<><MenuScreen {...props} /><LocationProbe /></>} />
        <Route path="*" element={<LocationProbe />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("MenuScreen", () => {
  beforeEach(() => {
    window.localStorage.clear();
    setLanguage("en");
  });

  it("renders exactly the four approved Menu tiles", () => {
    renderMenu();

    const grid = screen.getByTestId("menu-tile-grid");
    const tiles = within(grid).getAllByRole("button");

    expect(tiles).toHaveLength(4);
    expect(grid).toHaveTextContent("My Health");
    expect(grid).toHaveTextContent("Brain Power");
    expect(grid).toHaveTextContent("My Team");
    expect(grid).toHaveTextContent("Concierge");
    expect(grid).toHaveTextContent("Check-ins & medicines");
    expect(grid).toHaveTextContent("Memory, focus & calm");
    expect(grid).toHaveTextContent("Experts & support");
    expect(grid).toHaveTextContent("Everyday help");
    expect(screen.getByTestId("menu-shell")).toHaveClass("lg:max-w-[900px]");
    expect(MENU_TILES.map((tile) => tile.path)).toEqual([
      "/health",
      "/mind-memory",
      "/social-rooms/experts",
      "/concierge",
    ]);
    expect(screen.getByTestId("menu-tile-health").querySelector('[data-vyva-accent="pulse"]')).toBeInTheDocument();
    expect(screen.getByTestId("menu-tile-brain").querySelector('[data-vyva-accent="bridge"]')).toBeInTheDocument();
    expect(screen.getByTestId("menu-tile-community").querySelector('[data-vyva-accent="link"]')).toBeInTheDocument();
    expect(screen.getByTestId("menu-tile-concierge").querySelector('[data-vyva-accent="clapper"]')).toBeInTheDocument();
  });

  it("keeps the carousel out of the regular menu", () => {
    renderMenu();

    expect(screen.queryByRole("region", { name: "Explore and tell your story" })).not.toBeInTheDocument();
  });

  it("adds the two feature choices under the four tiles in the preview", () => {
    renderMenu({ showExperiencesPreview: true });

    expect(within(screen.getByTestId("menu-tile-grid")).getAllByRole("button")).toHaveLength(4);
    const carousel = screen.getByRole("region", { name: "Explore and tell your story" });
    expect(within(carousel).getByRole("button", { name: "Extraordinary Journeys" })).toHaveAttribute("aria-pressed", "true");
    expect(within(carousel).getByRole("button", { name: "My Life, My Stories" })).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(within(carousel).getByRole("link", { name: /Extraordinary Journeys/ }));
    expect(screen.getByTestId("location-probe")).toHaveTextContent("/dev/extraordinary-journeys");
  });

  it("routes each Menu tile to the existing app destination", () => {
    renderMenu();

    fireEvent.click(screen.getByTestId("menu-tile-brain"));

    expect(screen.getByTestId("location-probe")).toHaveTextContent("/mind-memory");
  });

  it("routes My Team and Concierge to their canonical destinations", () => {
    const community = renderMenu();

    fireEvent.click(screen.getByTestId("menu-tile-community"));
    expect(screen.getByTestId("location-probe")).toHaveTextContent("/social-rooms/experts");
    community.unmount();

    renderMenu();
    fireEvent.click(screen.getByTestId("menu-tile-concierge"));
    expect(screen.getByTestId("location-probe")).toHaveTextContent("/concierge");
  });

  it("can override tile paths for the isolated Home/Nav design preview", () => {
    renderMenu({
      tilePathOverrides: {
        health: "/dev/home-master/health",
        brain: "/dev/home-master/brain",
        community: "/dev/home-master/community-team",
        concierge: "/dev/home-master/concierge",
      },
    });

    fireEvent.click(screen.getByTestId("menu-tile-health"));
    expect(screen.getByTestId("location-probe")).toHaveTextContent("/dev/home-master/health");
  });

  it("returns to Home from the voice button", () => {
    renderMenu();

    fireEvent.click(screen.getByTestId("button-menu-voice-home"));

    expect(screen.getByTestId("location-probe")).toHaveTextContent("/");
  });

  it("opens the full profile from the quick menu heading", () => {
    renderMenu();
    fireEvent.click(screen.getByTestId("button-menu-profile"));
    fireEvent.click(screen.getByTestId("button-menu-profile-overview"));
    expect(screen.getByTestId("location-probe")).toHaveTextContent("/onboarding/profile");
  });

  it("opens My profile in-place from manual mode before protected routes", () => {
    renderMenu();

    fireEvent.click(screen.getByTestId("button-menu-profile"));

    const profileMenu = screen.getByTestId("menu-profile-menu");
    expect(profileMenu).toBeInTheDocument();
    expect(profileMenu).toHaveTextContent("My profile");
    expect(profileMenu).toHaveClass("md:max-w-[720px]");
    expect(profileMenu).toHaveClass("md:top-1/2");
    expect(profileMenu).toHaveClass("md:-translate-y-1/2");
    expect(screen.getByTestId("menu-profile-menu-links")).toHaveClass("md:grid-cols-2");
    expect(screen.getByTestId("button-menu-profile-menu-backdrop")).toHaveClass("md:backdrop-blur-[3px]");
    expect(screen.getByTestId("location-probe")).toHaveTextContent("/menu");
    expect(screen.getByTestId("button-menu-profile-account").querySelector('[data-vyva-accent="id"]')).toBeInTheDocument();
    expect(screen.getByTestId("button-menu-profile-health").querySelector('[data-vyva-accent="pulse"]')).toBeInTheDocument();
    expect(screen.getByTestId("button-menu-profile-medications").querySelector('[data-vyva-accent="divider"]')).toBeInTheDocument();
    expect(screen.getByTestId("button-menu-profile-emergency").querySelector('[data-vyva-accent="check"]')).toBeInTheDocument();
    expect(screen.getByTestId("button-menu-profile-care-team").querySelector('[data-vyva-accent="link"]')).toBeInTheDocument();
    expect(screen.getByTestId("button-menu-profile-providers").querySelector('[data-vyva-accent="scope"]')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("button-menu-profile-account"));

    expect(screen.getByTestId("location-probe")).toHaveTextContent("/onboarding/profile/group/account");
  });

  it("can return to the public Home preview when rendered by the dev preview route", () => {
    renderMenu({ backPath: "/dev/home-master" });

    fireEvent.click(screen.getByTestId("button-menu-voice-home"));

    expect(screen.getByTestId("location-probe")).toHaveTextContent("/dev/home-master");
  });

  it("uses the right-side purple voice control instead of a back control", () => {
    renderMenu();

    const voiceHomeButton = screen.getByTestId("button-menu-voice-home");

    expect(screen.queryByTestId("button-menu-back")).not.toBeInTheDocument();
    expect(voiceHomeButton).not.toHaveClass("justify-self-end");
    expect(voiceHomeButton).toHaveClass("h-10");
    expect(voiceHomeButton).toHaveClass("w-10");
    expect(voiceHomeButton).toHaveClass("!min-h-10");
    expect(voiceHomeButton).toHaveClass("bg-vyva-purple");
    expect(voiceHomeButton).toHaveClass("text-white");
  });

  it("uses a cohesive dark Menu surface when the Home master theme is dark", () => {
    window.localStorage.setItem(HOME_MASTER_THEME_STORAGE_KEY, "dark");

    renderMenu();

    expect(screen.getByTestId("menu-screen")).toHaveAttribute("data-theme", "dark");
    expect(screen.getByTestId("menu-screen")).toHaveClass("bg-[radial-gradient(circle_at_50%_-10%,#21162A_0%,#160D1C_46%,#110914_100%)]");
    expect(screen.getByTestId("menu-tile-health")).toHaveClass("md:bg-white/5");
    expect(screen.getByTestId("button-menu-profile")).toBeInTheDocument();
  });

  it("groups mobile actions with a single visible hint per destination", () => {
    renderMenu();

    const grid = screen.getByTestId("menu-tile-grid");
    const firstTile = screen.getByTestId("menu-tile-health");

    expect(grid).toHaveClass("grid", "grid-cols-1", "max-md:divide-y", "md:grid-cols-2", "md:gap-5");
    expect(firstTile).toHaveClass("min-h-[92px]", "md:min-h-[136px]", "w-full", "md:rounded-[26px]");
    expect(screen.getByTestId("menu-tile-health-title")).toHaveTextContent("My Health");
    expect(screen.getByTestId("menu-tile-health-title")).toHaveClass("font-display", "text-[20px]", "font-semibold", "md:text-[24px]");
    expect(screen.getByTestId("menu-tile-health-title")).not.toHaveClass("truncate");
    expect(screen.getByTestId("menu-tile-health-title").parentElement).toHaveClass("vyva-home-master-fixed-type");
    for (const tile of MENU_TILES) {
      expect(within(grid).getByText(tile.detail)).not.toHaveClass("sr-only");
    }
    expect(firstTile).toHaveAccessibleName("My Health. Check-ins & medicines");
    expect(firstTile.querySelector('[data-vyva-icon="utility"]')).toBeInTheDocument();
    expect(firstTile.querySelector("svg.lucide-chevron-right")).toBeInTheDocument();
    expect(firstTile.querySelector("svg.lucide-arrow-up-right")).not.toBeInTheDocument();
  });

  it("matches the Home master responsive shell width without becoming fixed-width", () => {
    renderMenu();

    const shell = screen.getByTestId("menu-shell");
    const topbar = screen.getByTestId("menu-topbar");

    expect(shell).toHaveClass("w-full");
    expect(shell).toHaveClass("max-w-[430px]");
    expect(shell).toHaveClass("sm:max-w-[680px]");
    expect(shell).toHaveClass("lg:max-w-[900px]");
    expect(shell).toHaveClass("px-6", "sm:px-7", "pt-4");
    expect(topbar).toHaveClass("grid-cols-[40px_1fr_40px]");
    expect(topbar).not.toHaveClass("px-1", "sm:px-3", "lg:px-5");
    expect(screen.getByTestId("button-menu-profile")).toHaveClass("h-10", "w-10");
    expect(screen.getByTestId("button-menu-voice-home")).toHaveClass("h-10", "w-10");
    expect(screen.getByTestId("menu-screen")).not.toHaveClass("px-5", "md:px-8");
    expect(screen.getByRole("heading", { name: "Menu" })).not.toHaveClass("sr-only");
    expect(screen.getByTestId("menu-grid-stage")).toHaveClass("md:items-center");
    expect(screen.getByTestId("menu-screen")).not.toHaveClass("pb-[calc(120px+env(safe-area-inset-bottom))]");
  });
});
