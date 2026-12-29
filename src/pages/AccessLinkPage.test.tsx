import { StrictMode } from "react";
import { act, render, screen } from "@testing-library/react";
import { createMemoryRouter, MemoryRouter, Route, RouterProvider, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AccessLinkPage from "./AccessLinkPage";

const mocks = vi.hoisted(() => ({
  clearQueries: vi.fn(),
  refreshCurrentUser: vi.fn(),
  setToken: vi.fn(),
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ refreshCurrentUser: mocks.refreshCurrentUser }),
}));

vi.mock("@/lib/auth", () => ({ setToken: mocks.setToken }));
vi.mock("@/lib/queryClient", () => ({ queryClient: { clear: mocks.clearQueries } }));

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
        <MemoryRouter initialEntries={["/access/one-use-token"]}>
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
    expect(mocks.clearQueries).toHaveBeenCalledTimes(1);
    expect(mocks.refreshCurrentUser).toHaveBeenCalledTimes(1);
  });

  it("consumes a new token when the route changes on the mounted page", async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce({
        ok: false,
        json: async () => ({ error: "Invalid first token" }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ token: "second-session", destination: "/mind-memory" }),
      } as Response);

    const router = createMemoryRouter(
      [
        { path: "/access/:token", element: <AccessLinkPage /> },
        { path: "/mind-memory", element: <div data-testid="second-destination" /> },
      ],
      { initialEntries: ["/access/invalid-token"] },
    );
    render(<RouterProvider router={router} />);

    expect(await screen.findByText("Invalid first token")).toBeInTheDocument();
    await act(async () => {
      await router.navigate("/access/valid-token");
    });

    expect(await screen.findByTestId("second-destination")).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(mocks.setToken).toHaveBeenCalledWith("second-session");
  });
});
