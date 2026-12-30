import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import LoginPage from "./LoginPage";
import ProfileSelectPage from "./ProfileSelectPage";
vi.mock("@/lib/queryClient", () => ({ apiFetch: vi.fn(), queryClient: {} }));

const user = vi.hoisted(() => ({ role: "admin", needsProfileSelection: false }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user, isLoading: false }) }));
vi.mock("@/hooks/useVyvaVoice", () => ({ useVyvaVoice: () => ({ transcript: [], stopVoice: vi.fn() }) }));
vi.mock("@tanstack/react-query", () => ({ useQuery: () => ({
  data: { needsProfileSelection: false, needsProfileSetup: false, profiles: [] }, isLoading: false,
}) }));
afterEach(cleanup);

it.each([true, false])("restores Life Book for an admin with profile selection %s", async (select) => {
  user.needsProfileSelection = select;
  render(
    <MemoryRouter initialEntries={[{ pathname: "/login", state: { from: "/life-book" } }]}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/profiles/select" element={<ProfileSelectPage />} />
        <Route path="/life-book" element={<p>Life Book destination</p>} />
        <Route path="/admin" element={<p>Admin dashboard</p>} />
      </Routes>
    </MemoryRouter>,
  );
  expect(await screen.findByText("Life Book destination")).toBeInTheDocument();
});
