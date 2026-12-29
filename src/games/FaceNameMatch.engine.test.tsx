import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import FaceNameMatch from "./FaceNameMatch";

vi.mock("../i18n", () => ({ useLanguage: () => ({ language: "en", t: (key: string, fallback: string) => fallback ?? key }) }));
vi.mock("./shared/gameDataApi", () => ({ gameData: { table: vi.fn(() => { throw new Error("No legacy database access allowed"); }) } }));
vi.mock("./shared/brainCoachSessions", () => ({ recordCognitiveSession: vi.fn() }));
const step = {
  content: { id: "fixture", language: "de", payload: { persona_ids: ["p1", "p2"] } },
  params: { study_seconds: 30, recall_modes: ["name_to_face"] }, level: 1,
  assets: [
    { id: "p1", labels: { name_en: "Stephen", name_de: "Siegfried" }, attributes: { avatar_config: {} } },
    { id: "p2", labels: { name_en: "Mary", name_de: "Maria" }, attributes: { avatar_config: {} } },
  ],
};
afterEach(cleanup);
it("uses served-language names in the study display even when the interface is English", async () => {
  render(<FaceNameMatch userId="synthetic" engineStep={step} onEngineTrace={vi.fn()} onExit={vi.fn()} />);
  fireEvent.click(await screen.findByTestId("button-face-name-start"));
  expect(await screen.findByText("Siegfried")).toBeInTheDocument();
  expect(screen.getByText("Maria")).toBeInTheDocument();
  expect(screen.queryByText("Stephen")).not.toBeInTheDocument();
});
it.each([
  ["name_to_face", "whichFace"],
  ["face_to_name", "faceQuestion"],
])("shows the recall prompt once for %s", async (mode, prompt) => {
  const round = { ...step, params: { ...step.params, recall_modes: [mode] } };
  render(<FaceNameMatch userId="synthetic" engineStep={round} onEngineTrace={vi.fn()} onExit={vi.fn()} />);
  fireEvent.click(await screen.findByTestId("button-face-name-start"));
  fireEvent.click(await screen.findByTestId("button-face-name-recall"));
  expect(await screen.findByText(`brainGames.faceName.${prompt}`)).toBeVisible();
  expect(screen.getAllByTestId(/^option-face-name-/)).toHaveLength(2);
});
it("uses the same English fallback as server scoring when a served-language name is absent", async () => {
  const fallbackStep = { ...step, content: { ...step.content, language: "fr" } };
  render(<FaceNameMatch userId="synthetic" engineStep={fallbackStep} onEngineTrace={vi.fn()} onExit={vi.fn()} />);
  fireEvent.click(await screen.findByTestId("button-face-name-start"));
  expect(await screen.findByText("Stephen")).toBeInTheDocument();
  expect(screen.queryByText("Siegfried")).not.toBeInTheDocument();
});
it.each([{ assets: [] }, { assets: step.assets.slice(0, 1) }, { assets: step.assets.map((asset) => ({ ...asset, attributes: { avatar_config: null } })) }])("offers a way out for missing assets instead of hanging or using legacy content: %j", async ({ assets }) => {
  const onExit = vi.fn();
  render(<FaceNameMatch userId="synthetic" engineStep={{ ...step, assets }} onEngineTrace={vi.fn()} onExit={onExit} />);
  expect(await screen.findByRole("alert")).toHaveTextContent("could not start");
  fireEvent.click(screen.getByRole("button", { name: "Go back" }));
  expect(onExit).toHaveBeenCalledOnce();
});
