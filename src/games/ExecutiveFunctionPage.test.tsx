import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it } from "vitest";
import { setLanguage } from "@/i18n";
import AttentionBoostersPage from "./AttentionBoostersPage";
import SensesPage from "./SensesPage";
import ExecutiveFunctionPage from "./ExecutiveFunctionPage";

describe("ExecutiveFunctionPage", () => {
  beforeEach(() => {
    window.localStorage.clear();
    setLanguage("en");
  });

  it("keeps sorting in Think & Plan without the relocated activities", () => {
    render(
      <MemoryRouter initialEntries={["/executive-function"]}>
        <Routes>
          <Route path="/executive-function" element={<ExecutiveFunctionPage />} />
          <Route path="/brain-coach/activity/category_sort" element={<h1>Category Sort page</h1>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByTestId("executive-function-flow-shell")).toHaveAttribute("data-flow-id", "brain_coach.activity_session");
    expect(screen.getByTestId("executive-function-flow-shell")).toHaveAttribute("data-registry-scene", "brain_coach.activity_session.improve_thinking");
    expect(screen.getByTestId("button-brain-coach-category-voice")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Number Trails|Curious Minds/i })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Category Sort/i }));
    expect(screen.getByRole("heading", { name: "Category Sort page" })).toBeInTheDocument();
  });

  it.each([
    ["/brain-coach/focus", AttentionBoostersPage, "Number Trails", "number_trails"],
    ["/brain-coach/calm", SensesPage, "Curious Minds", "curious_minds"],
  ] as const)("opens the relocated game from %s", (path, Hub, title, id) => {
    render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path={path} element={<Hub />} />
          <Route path={`/brain-coach/activity/${id}`} element={<h1>{title} page</h1>} />
        </Routes>
      </MemoryRouter>,
    );
    const button = screen.getByRole("button", { name: new RegExp(title, "i") });
    if (id === "number_trails") expect(button.querySelector('[data-vyva-accent="path"]')).toBeInTheDocument();
    fireEvent.click(button);
    expect(screen.getByRole("heading", { name: title + " page" })).toBeInTheDocument();
  });
});
