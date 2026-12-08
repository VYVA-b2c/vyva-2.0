import { StrictMode } from "react";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AccessLinkPage from "./AccessLinkPage";

const mocks = vi.hoisted(() => ({
  refreshCurrentUser: vi.fn(),
  setToken: vi.fn(),
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ refreshCurrentUser: mocks.refreshCurrentUser }),
}));

vi.mock("@/lib/auth", () => ({ setToken: mocks.setToken }));

describe("AccessLinkPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.refreshCurrentUser.mockResolvedValue({ id: "synthetic-user" });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ token: "signed-session", destination: "/mind-memory" }),
    }));
  });

  it("consumes once, refreshes auth state, and reaches the destination under StrictMode", async () => {
    render(
      <StrictMode>
        <MemoryRouter
          initialEntries={["/access/one-use-token"]}
          future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
        >
          <Routes>
            <Route path="/access/:token" element={<AccessLinkPage />} />
            <Route path="/mind-memory" element={<div data-testid="brain-coach-destination" />} />
          </Routes>
        </MemoryRouter>
      </StrictMode>,
    );

    expect(await screen.findByTestId("brain-coach-destination")).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(mocks.setToken).toHaveBeenCalledWith("signed-session");
    expect(mocks.refreshCurrentUser).toHaveBeenCalledTimes(1);
  });
});
