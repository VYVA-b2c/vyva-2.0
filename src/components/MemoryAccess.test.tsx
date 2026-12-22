import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CoachMemoryLink } from "./MemoryAccess";
import { MyMemories } from "@/pages/settings/MyMemories";
import { ProfileMenu } from "./ProfileMenu";

const state = vi.hoisted(() => ({ profileId: "owner", language: "en", request: vi.fn() }));
vi.mock("@/contexts/ProfileContext", () => ({
  useOptionalProfile: () => ({ profile: { profileId: state.profileId } }),
}));
vi.mock("@/i18n", () => ({ useLanguage: () => ({ language: state.language }) }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (_key: string, value: string) => value }) }));
vi.mock("@/lib/queryClient", () => ({ apiFetch: state.request }));
vi.mock("@/pages/settings/CoachConversation", () => ({ CoachConversation: () => <div>Voice controls</div> }));
vi.mock("@/hooks/useReadableTextSize", () => ({ useReadableTextSize: () => ({ isLarge: false }) }));

beforeEach(() => {
  vi.stubEnv("VITE_SHARED_MEMORY", "1");
  state.profileId = "owner";
  state.language = "en";
  state.request.mockResolvedValue({ ok: true, json: async () => ({ revision: 1, items: [], grants: [], status: "off" }) });
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

function menu(onNavigate = vi.fn()) {
  return <ProfileMenu source="home" isDark={false} onClose={vi.fn()} onMode={vi.fn()} onNavigate={onNavigate} />;
}

it("links directly from the profile menu without requesting private data", () => {
  const navigate = vi.fn();
  render(menu(navigate));
  fireEvent.click(screen.getByRole("button", { name: /My Memories/ }));
  expect(navigate).toHaveBeenCalledWith("/settings/privacy?section=memories");
  expect(state.request).not.toHaveBeenCalled();
});

it("hides shortcuts without an active profile or when disabled", () => {
  state.profileId = "";
  const { rerender } = render(menu());
  expect(screen.queryByText("My Memories")).toBeNull();
  state.profileId = "owner";
  vi.stubEnv("VITE_SHARED_MEMORY", "0");
  rerender(menu());
  expect(screen.queryByText("My Memories")).toBeNull();
});

it.each(["en", "de", "es", "fr", "pt"])("opens the matching %s panel without enabling memory", async (language) => {
  state.language = language;
  const { container } = render(<MemoryRouter><Routes>
    <Route path="/" element={<CoachMemoryLink />} />
    <Route path="/settings/privacy" element={<MyMemories />} />
  </Routes></MemoryRouter>);
  const button = screen.getByRole("button");
  const label = button.querySelector("strong")?.textContent;
  expect(label).toBeTruthy();
  fireEvent.click(button);
  await waitFor(() => expect(container.firstElementChild?.shadowRoot?.querySelector("details")).toBeTruthy());
  const panel = container.firstElementChild?.shadowRoot;
  await waitFor(() => expect(panel?.querySelector("button")).toBeTruthy());
  expect(panel?.querySelector("details")?.open).toBe(true);
  expect(panel?.querySelector("summary")?.textContent).toContain(label);
  expect(state.request.mock.calls.map(([, init]) => JSON.parse(init.body).op)).toEqual(["review"]);
  expect(screen.queryByText("Voice controls")).toBeNull();
});

it("keeps the ordinary privacy page collapsed", () => {
  const { container } = render(<MemoryRouter><MyMemories /></MemoryRouter>);
  expect(container.firstElementChild?.shadowRoot?.querySelector("details")?.open).toBe(false);
});
