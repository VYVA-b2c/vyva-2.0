import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { recallCopy } from "./WordRecallStatus";
import { setLanguage, translate } from "@/i18n";
import { getGameHistory, saveGameResult } from "./gameStorage";
import type { GameResult } from "./types";
import MemoryGameRunner, { createWordRecallNumberChallenge, getWordRecallRequiredCount, scoreWordRecallChoices } from "./MemoryGameRunner";

const mocks = vi.hoisted(() => ({
  speakSequence: vi.fn(),
  stopTts: vi.fn(),
  startListening: vi.fn(() => false),
  stopListening: vi.fn(),
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "user-1" } }),
}));

vi.mock("@/hooks/useVyvaVoice", () => ({
  useOptionalVyvaVoice: () => null,
  useTtsReadout: () => ({
    speakSequence: mocks.speakSequence,
    stopTts: mocks.stopTts,
    isTtsSpeaking: false,
  }),
}));

vi.mock("@/components/VoiceActionFulfillmentPanel", () => ({
  default: () => null,
}));

vi.mock("./useSpeechRecognition", () => ({
  useSpeechRecognition: () => ({
    isSupported: false,
    isListening: false,
    startListening: mocks.startListening,
    stopListening: mocks.stopListening,
  }),
}));

vi.mock("./gameStorage", async () => {
  const actual = await vi.importActual<typeof import("./gameStorage")>("./gameStorage");
  return {
    ...actual,
    getGameHistory: vi.fn(),
    saveGameResult: vi.fn(),
  };
});

function renderMemoryGame(initialEntry: string) {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/memory-games/:gameType" element={<MemoryGameRunner />} />
        <Route path="/brain-coach/activity/:gameType" element={<MemoryGameRunner />} />
        <Route path="/dev/connections" element={<MemoryGameRunner forcedGameType="association_memory" />} />
      </Routes>
    </MemoryRouter>,
  );
}

function renderWordRecall() {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({sessions:[]}))));
  return renderMemoryGame("/memory-games/word_recall?level=1&variant=word_recall-l1-v1");
}

function renderRhythmTap() {
  return render(
    <MemoryRouter initialEntries={["/attention-boosters/rhythm-tap?level=1&variant=sequence_memory-l1-v1"]}>
      <Routes>
        <Route
          path="/attention-boosters/rhythm-tap"
          element={<MemoryGameRunner forcedGameType="sequence_memory" returnPath="/attention-boosters" />}
        />
      </Routes>
    </MemoryRouter>,
  );
}

function visualResult(minutesAgo: number, level = 1): GameResult {
  return {
    userId: "user-1",
    gameType: "memory_match",
    cognitiveDomain: "visual_memory",
    variantId: `memory_match-l${level}-v${minutesAgo + 2}`,
    level,
    score: 500,
    accuracy: 100,
    mistakes: 0,
    durationSeconds: 20,
    completedAt: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
    language: "en",
  };
}

function seedVisual(rows: GameResult[] = []) {
  localStorage.setItem("vyva.visual.v1.user-1:history", JSON.stringify(rows));
  vi.stubGlobal("fetch", async (url:string, init?:RequestInit) => {
    if(url==="/api/auth/me")return Response.json({id:"user-1"});
    if(url.includes("activityType=memory_match"))return Response.json({sessions:[],nextCursor:null});
    if(url!=="/api/games/sessions")throw Error("Unexpected route");
    return Response.json({session:{...JSON.parse(String(init?.body)),userId:"user-1"}});
  });
}

async function completeLevelOneVisualMemoryBoard() {
  const cards = await screen.findAllByTestId("visual-memory-card");

  fireEvent.click(cards[0]);
  fireEvent.click(cards[5]);
  await act(async () => {
    await new Promise((resolve) => window.setTimeout(resolve, 500));
  });
  fireEvent.click(cards[1]);
  fireEvent.click(cards[2]);
  await act(async () => {
    await new Promise((resolve) => window.setTimeout(resolve, 500));
  });
  fireEvent.click(cards[3]);
  fireEvent.click(cards[4]);
  await act(async () => {
    await new Promise((resolve) => window.setTimeout(resolve, 500));
  });
}

async function completeEightPairVisualMemoryBoard() {
  const cards = await screen.findAllByTestId("visual-memory-card");
  const pairs = [[0, 15], [1, 2], [3, 4], [5, 6], [7, 8], [9, 10], [11, 12], [13, 14]];

  for (const [first, second] of pairs) {
    fireEvent.click(cards[first]);
    fireEvent.click(cards[second]);
    await act(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 325));
    });
  }
}

describe("MemoryGameRunner word recall", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("requires every word to progress", () => {
    expect(getWordRecallRequiredCount(3)).toBe(3);
    expect(getWordRecallRequiredCount(4)).toBe(4);
    expect(getWordRecallRequiredCount(5)).toBe(5);
    expect(getWordRecallRequiredCount(6)).toBe(6);
  });

  it("penalizes selecting distractors instead of awarding full accuracy", () => {
    expect(scoreWordRecallChoices(
      ["bread", "milk", "cheese"],
      ["bread", "milk", "cheese", "table", "coat", "door", "dog"],
    )).toMatchObject({ accuracy: 43, score: 43, mistakes: 4 });
  });

  it("adds a small first-word and order challenge without replacing recognition", () => {
    expect(scoreWordRecallChoices(["bread", "milk", "cheese"], ["milk", "bread", "cheese"], "first")).toMatchObject({ accuracy: 80, mistakes: 1 });
    expect(scoreWordRecallChoices(["bread", "milk", "cheese"], ["bread", "cheese", "milk"], "order")).toMatchObject({ accuracy: 80, mistakes: 2 });
  });

  it("randomizes a larger number-order pause as difficulty increases", () => {
    const build = createWordRecallNumberChallenge(9);
    const challenge = createWordRecallNumberChallenge(13);
    const mastery = createWordRecallNumberChallenge(17);

    expect(build).toHaveLength(4);
    expect(challenge).toHaveLength(5);
    expect(mastery).toHaveLength(6);
    expect(new Set(mastery).size).toBe(6);
    expect(mastery.some((value) => value >= 10)).toBe(true);
  });

  it("chooses the theme before opening the word round", async () => {
    renderWordRecall();

    expect(await screen.findByRole("heading", { name: "Choose a theme" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /Remember 3 words/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Garden/i }));
    fireEvent.click(screen.getByRole("button", { name: "Start game" }));

    expect(await screen.findByRole("heading", { name: "Remember 3 words" })).toBeInTheDocument();
    expect(screen.getByText("bird")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Garden/i })).not.toBeInTheDocument();
  });
  it("never narrates Word Recall even when the saved audio preference is enabled", async () => {
    window.localStorage.setItem("vyva_memory_audio_muted", "false");
    renderWordRecall();
    expect(await screen.findByRole("heading", { name: "Choose a theme" })).toBeInTheDocument();
    expect(screen.queryByText("bread")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Start game" }));
    await screen.findByRole("button", { name: "Hide words" });
    expect(screen.getByRole("heading", { name: "Remember 3 words" })).toBeInTheDocument();
    expect(screen.queryByText("3 words", { selector: "span" })).not.toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(mocks.speakSequence).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Hide words" }));
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(mocks.speakSequence).not.toHaveBeenCalled();
  });

  it("caps recall choices at the number of studied words", async () => {
    renderWordRecall();
    fireEvent.click(await screen.findByRole("button", { name: "Start game" }));
    fireEvent.click(await screen.findByRole("button", { name: /hide words/i }));
    for (const word of ["bread", "milk", "cheese"]) {
      fireEvent.click(await screen.findByRole("button", { name: word }));
    }
    fireEvent.click(await screen.findByRole("button", { name: "soup" }));

    expect(screen.getByRole("button", { name: "soup" })).toHaveAttribute("aria-pressed", "false");
  });
  beforeEach(() => {
    setLanguage("en");
    mocks.speakSequence.mockClear();
    mocks.stopTts.mockClear();
    mocks.startListening.mockClear();
    mocks.stopListening.mockClear();
    vi.mocked(saveGameResult).mockReset();
    vi.mocked(saveGameResult).mockReturnValue(new Promise<void>(() => undefined));
    vi.mocked(getGameHistory).mockReset();
    vi.mocked(getGameHistory).mockResolvedValue([]);
    vi.spyOn(Math, "random").mockReturnValue(0);
    window.scrollTo = vi.fn();
    window.localStorage.clear();
  });

  it.each([
    ["en", "Start game", "Blue", "Hide words"],
    ["es", "Empezar juego", "Azul", "Ocultar palabras"],
    ["fr", "Commencer", "Bleu", "Masquer les mots"],
    ["de", "Spiel starten", "Blau", "Wörter ausblenden"],
    ["it", "Inizia il gioco", "Blu", "Nascondi le parole"],
    ["pt", "Começar o jogo", "Azul", "Ocultar palavras"],
  ] as const)("%s restores every earned stage from account history and completes six words", async (language, start, blue, hide) => {
    setLanguage(language);
    const t = (key: string) => translate(language, "wordRecall." + key);
    const heading = (n: number) => t("memorizeLabel").replace("{{count}}", String(n));
    const sessions: Record<string, unknown>[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/auth/me") return Response.json({ id: "user-1" });
      if (url.startsWith("/api/games/history")) return Response.json({ sessions: [...sessions].reverse() });
      if (url !== "/api/games/sessions" || init?.method !== "POST") throw Error("Unexpected request");
      const session = { ...JSON.parse(String(init.body)), userId: "user-1" };
      sessions.push(session);
      return Response.json({ session });
    }));
    const click = async (name: string) => fireEvent.click(await screen.findByRole("button", { name }));
    for (let n = 3; n <= 6; n++) {
      localStorage.clear();
      const page = renderMemoryGame("/memory-games/word_recall");
      const { txt } = recallCopy(language, n);
      await screen.findByText(txt("stage"));
      await click(start);
      for (const [i, streak] of [1, 2, 0, 1, 2, 3].entries()) {
        await screen.findByRole("heading", { name: heading(n) });
        const words = Array.from(page.container.querySelectorAll('section span[class*="text-[21px]"]'),
          node => node.textContent!);
        expect(words).toHaveLength(n);
        await click(hide);
        if (n > 3) await click(n === 5 ? blue : t("continueButton"));
        for (const word of words.slice(0, i === 2 ? n - 1 : n)) await click(word);
        await click(t("continueButton"));
        await screen.findByText(txt("saved"));
        expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", String(streak));
        if (i < 5) await click(txt("keepGoing"));
      }
      if (n < 6) {
        await click(txt("advance"));
        await screen.findByRole("heading", { name: heading(n + 1) });
      } else {
        expect(screen.getByText(txt("mastered"))).toBeInTheDocument();
      }
      page.unmount();
    }
    expect(sessions).toHaveLength(24);
    expect(new Set(sessions.map(s => s.clientResultId)).size).toBe(24);
  }, 30000);

  it("shows one earned round and the device-only save while the server is pending", async () => {
    renderWordRecall();

    fireEvent.click(await screen.findByRole("button", { name: "Start game" }));
    fireEvent.click(await screen.findByRole("button", { name: /hide words/i }));
    expect(screen.getByRole("heading", { name: "Which 3 words do you remember?" })).toBeInTheDocument();
    expect(screen.getByText("Choose every word you remember.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /say the words/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByText(/remembered 0\/3/i)).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "bread" }));
    fireEvent.click(await screen.findByRole("button", { name: "milk" }));
    fireEvent.click(await screen.findByRole("button", { name: "cheese" }));

    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    expect(await screen.findByText("3/3")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");
    expect(screen.getByText(/2 more to level up/)).toBeInTheDocument();
    expect(screen.getByRole("button", {name:"Play again"})).not.toBeDisabled();
    expect(screen.getByText(/Sync pending/)).toBeInTheDocument();
    expect(screen.queryByRole("button",{name:"Move to 4 words"})).not.toBeInTheDocument();
    expect(screen.queryByText(/Recall all 3 words/)).not.toBeInTheDocument();
    expect(screen.getByText("New theme")).not.toBeVisible();
    expect(screen.getByRole("dialog").querySelector("dl")).toBeNull();
    const key=Object.keys(localStorage).find(key=>key.startsWith("vyva.recall.v1.user-1:pending:"));
    expect(JSON.parse(localStorage.getItem(key!)!)).toMatchObject({
      userId:"user-1",gameType:"word_recall",language:"en",metadata:{themeId:"food",wordCount:3,correctCount:3}
    });
  });

  it("runs Connections through study, neutral reset, deferred recall, and review", async () => {
    vi.mocked(saveGameResult).mockResolvedValueOnce();
    renderMemoryGame("/dev/connections?level=3&variant=association_memory-l3-v1");

    expect((await screen.findAllByText("Connections")).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Remember these plans")).toBeInTheDocument();
    expect(screen.getByText("red folder")).toBeInTheDocument();
    expect(screen.getByText("striped umbrella")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Start recall" }));

    expect(screen.getByText("Clear your mind")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "11" }));
    fireEvent.click(screen.getByRole("button", { name: "15" }));
    fireEvent.click(screen.getByRole("button", { name: "18" }));

    expect(screen.getByText(/Question 1\/4/)).toBeInTheDocument();
    expect(screen.queryByText("Correct connection")).not.toBeInTheDocument();
    for (let index = 0; index < 4; index += 1) {
      fireEvent.click(screen.getByRole("button", { name: "Not sure" }));
    }

    expect(await screen.findByText("Review")).toBeInTheDocument();
    expect(screen.getAllByText("Correct connection")).toHaveLength(4);
    expect(saveGameResult).toHaveBeenCalledWith(expect.objectContaining({
      gameType: "association_memory",
      score: 0,
      accuracy: 0,
      metadata: expect.objectContaining({
        roundVersion: "connections_v2",
        associationCount: 3,
        questionCount: 4,
        correctCount: 0,
        questionsAnswered: 0,
        resetKind: "number_order",
      }),
    }));

    fireEvent.click(screen.getByRole("button", { name: "See results" }));
    const tryAgainButton = await screen.findByRole("button", { name: "Try again" });
    expect(screen.getByRole("dialog", { name: "Keep practising!" })).toBeInTheDocument();
    expect(screen.getByText("80% to advance")).toBeInTheDocument();
    expect(screen.queryByText("0/4 connections remembered")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Next round" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Next level/i })).not.toBeInTheDocument();

    fireEvent.click(tryAgainButton);
    expect(await screen.findByText("Remember these plans")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Connections complete" })).not.toBeInTheDocument();
  });

  it("makes the next level explicit after reaching the 80 percent threshold", async () => {
    vi.mocked(saveGameResult).mockResolvedValueOnce();
    renderMemoryGame("/memory-games/association_memory?level=3&variant=association_memory-l3-v1");

    fireEvent.click(await screen.findByRole("button", { name: "Start recall" }));
    fireEvent.click(screen.getByRole("button", { name: "11" }));
    fireEvent.click(screen.getByRole("button", { name: "15" }));
    fireEvent.click(screen.getByRole("button", { name: "18" }));
    fireEvent.click(screen.getByRole("button", { name: "library" }));
    fireEvent.click(screen.getByRole("button", { name: "Daniel" }));
    fireEvent.click(screen.getByRole("button", { name: "green notebook" }));
    fireEvent.click(screen.getByRole("button", { name: "Maya" }));

    fireEvent.click(await screen.findByRole("button", { name: "See results" }));
    expect(await screen.findByRole("dialog", { name: "Excellent recall!" })).toBeInTheDocument();
    expect(screen.getByText("Level 4 unlocked")).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Next level 4" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Next round" })).not.toBeInTheDocument();
  });

  it("starts at three digits, ignores a locked URL and advances on three perfect answers", async () => {
    const sessions: Record<string, unknown>[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (url === "/api/auth/me") return Response.json({ id: "user-1" });
      if (url.includes("activityType=number_memory")) return Response.json({ sessions, nextCursor: null });
      if (url !== "/api/games/sessions") throw Error("Unexpected route");
      const session = { ...JSON.parse(String(init?.body)), userId: "user-1" };
      sessions.push(session);
      return Response.json({ session });
    });
    renderMemoryGame("/memory-games/number_memory?level=6&variant=number_memory-l6-v1");
    const click = async (name: string) => fireEvent.click(await screen.findByRole("button", { name }));
    await click("Show numbers");
    for (const streak of [1, 2, 0, 1, 2, 3]) {
      const shown = (await screen.findByTestId("number-digits")).textContent!;
      expect(shown).toHaveLength(3);
      await click("Hide and answer");
      expect(screen.queryByTestId("number-digits")).not.toBeInTheDocument();
      for (const digit of streak ? shown : "000") await click(digit);
      await click("Submit");
      expect(await screen.findByRole("progressbar")).toHaveAttribute("aria-valuenow", String(streak));
      await click(streak === 3 ? "Move to 4 digits" : "Play again");
    }
    expect(await screen.findByTestId("number-digits")).toHaveTextContent(/^\d{4}$/);
    expect(sessions).toHaveLength(6);
    expect(new Set(sessions.map(s => s.clientResultId)).size).toBe(6);
  }, 15000);

  it("shows Rhythm Tap instructions once and reopens them from the icon", async () => {
    setLanguage("en");
    renderRhythmTap();

    expect(await screen.findByRole("heading", { name: "How it works" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "I understand" }));

    expect(window.localStorage.getItem("sequenceMemory:tutorialSeen:v1:user-1")).toBe("true");
    expect(await screen.findByRole("button", { name: "Instructions" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Instructions" }));

    expect(await screen.findByRole("heading", { name: "How it works" })).toBeInTheDocument();
  });

  it("shows Visual Memory instructions once at Level 1 and reopens them on request", async () => {
    seedVisual();
    renderMemoryGame("/memory-games/memory_match?level=1&variant=memory_match-l1-foundation-fruit-v1");

    expect(await screen.findByRole("heading", { name: "Find the pairs" })).toBeInTheDocument();
    expect(screen.queryByText("Turn over two cards at a time.")).not.toBeInTheDocument();
    expect(screen.queryByText("Different pictures? Both cards turn back. Try another pair.")).not.toBeInTheDocument();
    expect(screen.getByText("Matching cards stay open.")).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Start Level 1" }));

    expect(window.localStorage.getItem("visualMemory:tutorialSeen:v1:user-1")).toBe("true");
    expect(screen.queryByRole("button", { name: "Pause VYVA's voice" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Let VYVA encourage me" })).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "Instructions" }));
    expect(await screen.findByRole("heading", { name: "Find the pairs" })).toBeInTheDocument();
  });

  it("starts Visual Memory above Level 1 without repeating basic instructions", async () => {
    seedVisual([visualResult(0, 1)]);
    renderMemoryGame("/memory-games/memory_match?level=2&variant=memory_match-l2-foundation-fruit-v1");

    expect(await screen.findByRole("region", { name: /Visual memory/i })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Find the pairs" })).not.toBeInTheDocument();
    expect(screen.queryByText("Tap two cards to find the pair.")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Instructions" })).toBeInTheDocument();
  });

  it("does not allow a direct URL to skip locked Visual Memory levels", async () => {
    seedVisual();
    window.localStorage.setItem("visualMemory:tutorialSeen:v1:user-1", "true");
    renderMemoryGame("/memory-games/memory_match?level=5&variant=memory_match-l5-foundation-fruit-v1");

    expect(await screen.findAllByTestId("visual-memory-card")).toHaveLength(6);
    expect(screen.getByText("Level 1")).toBeInTheDocument();
    expect(screen.queryByText("Level 3")).not.toBeInTheDocument();
  });

  it("replaces a stale variant URL with a valid board at the highest unlocked level", async () => {
    window.localStorage.setItem("visualMemory:tutorialSeen:v1:user-1", "true");
    seedVisual([visualResult(0, 20)]);
    renderMemoryGame("/memory-games/memory_match?level=1&variant=memory_match-l1-v1");

    expect(await screen.findAllByTestId("visual-memory-card")).toHaveLength(16);
    expect(screen.getByText("Level 5")).toBeInTheDocument();
  });

  it("keeps larger Visual Memory boards readable on narrow screens", async () => {
    seedVisual([visualResult(0, 4)]);
    renderMemoryGame("/memory-games/memory_match?level=5&variant=memory_match-l5-foundation-fruit-v1");

    expect(await screen.findAllByTestId("visual-memory-card")).toHaveLength(10);
    expect(screen.getByTestId("visual-memory-grid")).toHaveClass("grid-cols-5");
    expect(screen.getByText("Level 3")).toBeInTheDocument();
    expect(screen.getByText(/Pairs · 0/)).toBeInTheDocument();
    expect(screen.getByText(/0 misses/)).toBeInTheDocument();
    expect(screen.getByText("Streak 0/3")).toBeInTheDocument();
  });

  it("records one qualifying Visual Memory board without advancing", async () => {
    seedVisual();
    window.localStorage.setItem("visualMemory:tutorialSeen:v1:user-1", "true");
    renderMemoryGame("/memory-games/memory_match?level=1&variant=memory_match-l1-foundation-fruit-v1");

    await completeLevelOneVisualMemoryBoard();

    expect(await screen.findByRole("dialog")).toHaveTextContent("Streak 1/3");
    expect(mocks.speakSequence).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Move to 4 pairs" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Next round" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Play again" })).toBeInTheDocument();
  });

  it("unlocks four pairs on the third qualifying board", async () => {
    window.localStorage.setItem("visualMemory:tutorialSeen:v1:user-1", "true");
    seedVisual([1,2].map(n => ({...visualResult(n), metadata:{visualVersion:1,pairs:3,attempts:3}})));
    renderMemoryGame("/memory-games/memory_match?level=1&variant=memory_match-l1-foundation-fruit-v1");

    await completeLevelOneVisualMemoryBoard();

    expect(await screen.findByRole("dialog")).toHaveTextContent("Level complete!");
    expect(screen.getByRole("button", { name: "Move to 4 pairs" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Next round" })).not.toBeInTheDocument();

  });

  it("renders deterministic pattern cards without visible labels from Level 21", async () => {
    window.localStorage.setItem("visualMemory:tutorialSeen:v1:user-1", "true");
    seedVisual([visualResult(0, 20)]);
    renderMemoryGame("/memory-games/memory_match?level=21&variant=memory_match-l21-shapes-colour-v1");

    expect(await screen.findByText("Level 5")).toBeInTheDocument();
    const cards = await screen.findAllByTestId("visual-memory-card");
    expect(cards).toHaveLength(16);

    fireEvent.click(cards[0]);
    expect(await screen.findByTestId("visual-memory-pattern")).toBeInTheDocument();
    const accessibleLabel = cards[0].getAttribute("aria-label");
    expect(accessibleLabel).not.toMatch(/Hidden card/);
    expect(screen.queryByText(accessibleLabel!)).not.toBeInTheDocument();
  });

  it("offers replay after mastering eight pairs", async () => {
    window.localStorage.setItem("visualMemory:tutorialSeen:v1:user-1", "true");
    seedVisual([1,2].map(n => ({...visualResult(n,40), metadata:{visualVersion:1,pairs:8,attempts:8}})));
    renderMemoryGame("/memory-games/memory_match?level=40&variant=memory_match-l40-mastery-mixed-v1");

    await completeEightPairVisualMemoryBoard();

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Challenge complete!");
    expect(dialog).toHaveTextContent("Streak 3/3");
    expect(screen.getByRole("button", { name: "Play again" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
    expect(screen.queryByText(/Level 41/)).not.toBeInTheDocument();
  }, 10_000);
});

it.each(["en","es","fr","de","it","pt"] as const)("Sequences in %s restores each level, hides future answers and requires perfect rounds",async language=>{
  setLanguage(language);
  vi.useFakeTimers();
  const sessions: Record<string,unknown>[]=[];
  vi.stubGlobal("fetch",async(url:string,init?:RequestInit)=>{
    if(url==="/api/auth/me")return Response.json({id:"user-1"});
    if(url.includes("activityType=sequence_memory"))return Response.json({sessions:[...sessions].reverse(),nextCursor:null});
    if(url!=="/api/games/sequences/sessions" || init?.method!=="POST")throw Error("Unexpected route");
    const payload=JSON.parse(String(init.body));
    if(payload.expectedSequenceOwner!=="user-1" || payload.activityType!=="sequence_memory")
      return Response.json({error:"SEQUENCE_PLAYER_CHANGED"},{status:409});
    const session={...payload,userId:"user-1"};
    sessions.push(session);
    return Response.json({session});
  });
  const tick=async(ms=0)=>act(async()=>{await vi.advanceTimersByTimeAsync(ms)});
  try{
    for(let n=3;n<=8;n++){
      localStorage.clear();
      localStorage.setItem("sequenceMemory:tutorialSeen:v1:user-1","true");
      const page=renderRhythmTap();
      await tick();
      const {txt}=recallCopy(language,n,undefined,true);
      expect(screen.getByText(txt("stage"))).toBeInTheDocument();
      for(const streak of [1,2,0,1,2,3]){
        await tick(3400+1160*(n-1)+100);
        const tiles=()=>Array.from(page.container.querySelectorAll<HTMLButtonElement>("button[aria-disabled]")).filter(t=>/^[1234]$/.test(t.textContent??""));
        const pattern=Array.from(page.container.querySelectorAll("section div.border.shadow-sm")).map(e=>Number(e.textContent));
        expect(pattern).toHaveLength(n);
        await tick(1500);
        const buttons=tiles();
        expect(buttons.length).toBe(4);
        expect(page.container.querySelector("section div.border.shadow-sm")).toBeNull();
        for(const pos of streak?pattern:[pattern[0]%4+1])fireEvent.click(buttons[pos-1]);
        await tick();
        expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow",String(streak));
        expect(screen.getByText(txt("saved"))).toBeInTheDocument();
        if(streak!==3)fireEvent.click(screen.getByRole("button",{name:txt("keepGoing")}));
      }
      if(n<8)expect(screen.getByRole("button",{name:txt("advance")})).toBeInTheDocument();
      else expect(screen.getByText(txt("mastered"))).toBeInTheDocument();
      page.unmount();
    }
    expect(sessions).toHaveLength(36);
  }finally{vi.useRealTimers();vi.unstubAllGlobals();localStorage.clear()}
},40000);
