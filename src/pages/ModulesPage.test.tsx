import { readFileSync } from "node:fs";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { modulesCopy } from "@/lib/modulesCopy";
import { MODULES } from "../../shared/modules";
import { setLanguage } from "@/i18n";
import LifeBookPage from "./LifeBookPage";
import ModulesPage from "./ModulesPage";

const api = vi.hoisted(() => vi.fn());
const logout = vi.hoisted(() => vi.fn());
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ logout }) }));
vi.mock("@/lib/queryClient", () => ({ apiFetch: api }));

const list = (...on: string[]) => MODULES.map(({ key, path }) => ({ key, path, on: on.includes(key) }));
const at = (path: string) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/onboarding/modules" element={<ModulesPage onboarding />} />
      <Route path="/settings/modules" element={<ModulesPage />} />
      <Route path="/life-book" element={<LifeBookPage />} />
      <Route path="/onboarding/activation" element={<p>activation</p>} />
      <Route path="/login" element={<p>login</p>} />
      <Route path="/settings" element={<p>settings</p>} />
    </Routes>
  </MemoryRouter>,
);
beforeEach(() => {
  api.mockReset();
  logout.mockReset();
  window.localStorage.clear();
});

describe("module choice", () => {
  it("offers every module, starts with nothing chosen and continues after saving", async () => {
    api.mockResolvedValueOnce(Response.json({ enabled: true, modules: list() }));
    at("/onboarding/modules");
    expect(await screen.findAllByRole("switch")).toHaveLength(MODULES.length);
    for (const item of screen.getAllByRole("switch")) expect(item).toHaveAttribute("aria-checked", "false");
    fireEvent.click(screen.getByTestId("module-life_stories").querySelector("[role=switch]")!);
    api.mockResolvedValueOnce(Response.json({ enabled: true, modules: list("life_stories") }));
    fireEvent.click(screen.getByTestId("button-modules-save"));
    expect(await screen.findByText("activation")).toBeVisible();
    expect(JSON.parse(api.mock.calls[1][1].body)).toEqual({ on: ["life_stories"] });
  });

  it("leaves out the Life Book in Italian unless the person already has one", async () => {
    setLanguage("it");
    try {
      api.mockResolvedValueOnce(Response.json({ enabled: true, modules: list() }));
      const first = at("/onboarding/modules");
      expect(await screen.findAllByRole("switch")).toHaveLength(MODULES.length - 1);
      expect(screen.queryByTestId("module-life_stories")).toBeNull();
      first.unmount();
      api.mockResolvedValueOnce(Response.json({ enabled: true, modules: list("life_stories") }));
      at("/settings/modules");
      expect(await screen.findByTestId("module-life_stories")).toBeVisible();
    } finally {
      setLanguage("en");
    }
  });

  it("never holds anyone up when the step is off or cannot be read", async () => {
    api.mockResolvedValueOnce(Response.json({ enabled: false, modules: [] }));
    const first = at("/onboarding/modules");
    expect(await screen.findByText("activation")).toBeVisible();
    first.unmount();
    api.mockRejectedValueOnce(new Error("offline"));
    at("/settings/modules");
    expect(await screen.findByText("settings")).toBeVisible();
  });

  it("keeps the choice on screen and says so when saving fails", async () => {
    api.mockResolvedValueOnce(Response.json({ enabled: true, modules: list("life_stories") }));
    at("/settings/modules");
    const item = (await screen.findByTestId("module-life_stories")).querySelector("[role=switch]")!;
    fireEvent.click(item);
    api.mockResolvedValueOnce(new Response(null, { status: 503 }));
    fireEvent.click(screen.getByTestId("button-modules-save"));
    await waitFor(() => expect(screen.getByTestId("text-modules-error")).toBeVisible());
    expect(item).toHaveAttribute("aria-checked", "false");
  });

  it.each([["STORYTELLER_ONLY", "own"], ["NAME_NEEDED", "name"], ["", "unavailable"]] as const)(
    "explains %s in plain words when the book cannot open", async (code, key) => {
      api.mockResolvedValueOnce(Response.json({ code }, { status: 403 }));
      at("/life-book");
      const shown = (await screen.findByRole("alert")).textContent;
      expect(Object.values(modulesCopy).map((c) => c[key])).toContain(shown);
    });

  it.each([[404, "ACCOUNT_REQUIRED", "account"], [401, "", "expired"]] as const)(
    "offers explicit sign-in recovery on %s without automatically signing out", async (status, code, key) => {
      api.mockResolvedValueOnce(Response.json({code}, {status}));
      at("/life-book");
      const message = (await screen.findByRole("alert")).textContent;
      const copy = Object.values(modulesCopy).find(c => c[key] === message)!;
      expect(logout).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", {name: copy.switchAccount}));
      expect(await screen.findByText("login")).toBeVisible();
      expect(logout).toHaveBeenCalledTimes(1);
      expect(api).toHaveBeenCalledTimes(1);
    }
  );

  it("has every module and message in all six languages, and only real screens", () => {
    const routes = readFileSync("src/App.tsx", "utf8");
    for (const { path } of MODULES) if (path) expect(routes).toContain(`path="${path}"`);
    for (const copy of Object.values(modulesCopy)) {
      expect(Object.keys(copy.modules).sort()).toEqual(MODULES.map((m) => m.key).sort());
      expect(JSON.stringify(copy)).not.toMatch(/""|—/);
    }
  });
});
