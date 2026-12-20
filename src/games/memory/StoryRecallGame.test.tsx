import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { translate } from "@/i18n";
import { saveGameResult } from "./gameStorage";
import StoryRecallGame from "./StoryRecallGame";

const mocks = vi.hoisted(() => ({
  scoreRetell: vi.fn(),
  speakText: vi.fn(() => true),
  stopTts: vi.fn(),
}));

vi.mock("@/games/shared/useAIScoring", () => ({
  useAIScoring: () => ({
    scoreRetell: mocks.scoreRetell,
  }),
}));

vi.mock("@/hooks/useVyvaVoice", () => ({
  useTtsReadout: () => ({
    speakText: mocks.speakText,
    stopTts: mocks.stopTts,
    playbackStatus: "idle",
    isTtsSpeaking: false,
    isTtsSupported: true,
  }),
}));

vi.mock("./gameStorage", async () => {
  const actual = await vi.importActual<typeof import("./gameStorage")>("./gameStorage");
  return {
    ...actual,
    saveGameResult: vi.fn(() => Promise.resolve()),
    getGameHistory: vi.fn(() => Promise.resolve([])),
  };
});

const t = (path: string, fallback?: string) => translate("en", path, fallback);

function renderStoryRecall() {
  vi.clearAllMocks();
  mocks.scoreRetell.mockResolvedValue({
    covered: [1],
    not_covered: [2],
    covered_count: 1,
    total_count: 2,
    error: null,
  });

  return render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <StoryRecallGame
      plan={{
        gameType: "story_recall",
        level: 6,
        variantId: "story_recall-l6-v1",
        reasonLabel: "",
      }}
      localizedVariant={{
        title: "Ana's walk",
        prompt: "Read or listen to the story and answer from memory.",
        payload: {
          story: "Ana went out with her blue bag and bought bread at the corner shop.",
          keyFacts: ["Ana carried a blue bag.", "Ana bought bread."],
          choiceQuestions: [
            {
              prompt: "What colour was Ana's bag?",
              options: ["Blue", "Green", "Red"],
              answerIndex: 0,
            },
          ],
        },
      }}
      gameTitle="Short stories"
      gamePrompt="Read or listen to a short story."
      accentColor="#92400E"
      iconBg="#FEF3C7"
      cognitiveDomain="language"
      userId="user-1"
      language="en"
      t={t}
      onBack={vi.fn()}
      onOpenRecommended={vi.fn()}
      onOpenNextLevel={vi.fn()}
      onOpenSameGame={vi.fn()}
      actionLoading={null}
      />
    </MemoryRouter>,
  );
}

function answerGeneratedQuiz(questionCount = 3) {
  for (let index = 0; index < questionCount; index += 1) {
    const answer = screen.getAllByRole("button").find((button) => button.hasAttribute("aria-pressed"));
    expect(answer).toBeDefined();
    fireEvent.click(answer!);
    fireEvent.click(screen.getByRole("button", {
      name: index < questionCount - 1 ? "Next question" : "Continue to retell",
    }));
  }
}

describe("StoryRecallGame", () => {
  it("keeps all themes and challenge levels available in the compact setup", () => {
    renderStoryRecall();
    const theme = screen.getByRole("combobox", { name: "Theme" });
    expect(screen.getAllByRole("option")).toHaveLength(9);
    const option = screen.getAllByRole("option")[1] as HTMLOptionElement;
    fireEvent.change(theme, { target: { value: option.value } });
    expect(theme).toHaveValue(option.value);
    const stretch = screen.getByRole("button", { name: "Stretch" });
    fireEvent.click(stretch);
    expect(stretch).toHaveAttribute("aria-pressed", "true");
  });

  it("guides the story round into the shared completion dialog", async () => {
    renderStoryRecall();

    expect(screen.getByRole("heading", { name: "Choose your story" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Start story" }));

    expect(await screen.findByText(/Build 1\/5/)).toBeInTheDocument();
    expect(screen.getByText("Read, then hide the story.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Listen" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Resume" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Restart" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    expect(mocks.speakText).toHaveBeenCalledWith(expect.any(String), "en");

    fireEvent.click(screen.getByRole("button", { name: "Answer questions" }));
    expect(await screen.findByText("Answer from memory.")).toBeInTheDocument();

    answerGeneratedQuiz();

    fireEvent.change(await screen.findByPlaceholderText("Write the story here..."), {
      target: { value: "Ana had a blue bag and bought bread." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Submit retell" }));

    expect(await screen.findByRole("dialog", { name: "Well done" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Another in this theme" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "More games" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Choose a new theme" })).not.toBeInTheDocument();
    expect(saveGameResult).toHaveBeenCalledWith(expect.objectContaining({
      userId: "user-1",
      gameType: "story_recall",
      cognitiveDomain: "language",
      variantId: expect.stringMatching(/^story_recall-l6-/),
      language: "en",
      metadata: expect.objectContaining({
        adaptiveBaseline: 6,
        difficultyChoice: "recommended",
        scoringMode: "composite",
      }),
    }));
  });

  it("lets a player finish when no more details come back", async () => {
    renderStoryRecall();
    fireEvent.click(screen.getByRole("button", { name: "Start story" }));
    fireEvent.click(await screen.findByRole("button", { name: "Answer questions" }));
    answerGeneratedQuiz();
    fireEvent.click(screen.getByRole("button", { name: "I can't recall" }));

    expect(await screen.findByRole("dialog", { name: "Well done" })).toBeInTheDocument();
    expect(mocks.scoreRetell).not.toHaveBeenCalled();
  });
});
