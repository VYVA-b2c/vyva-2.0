import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { recallProgress, freshRecall, legacyLevel, recallPolicy } from "./wordRecallProgress";
import { createRecallJournal, loadRecallHistory, postRecall } from "./wordRecallJournal";
import { WordRecallStatus, recallCopy } from "./WordRecallStatus";
import { getGameDefinition } from "./memoryGameRegistry";
import type { GameResult } from "./types";

const owner = "synthetic-a";
function result(i: number, n = 3, hits = n): GameResult {
  return {
    userId: owner,
    clientResultId: "round-" + i,
    gameType: "word_recall",
    level: legacyLevel(n),
    variantId: "word_recall-l" + legacyLevel(n) + "-v1",
    cognitiveDomain: "episodic_memory",
    language: "es",
    score: (100 * hits) / n,
    accuracy: (100 * hits) / n,
    durationSeconds: 12,
    completedAt: new Date(1700000000000 + i * 1000).toISOString(),
    mistakes: n - hits,
    metadata: { wordCount: n, correctCount: hits, recallVersion: 2 },
  };
}
const response = (payload: unknown) => new Response(JSON.stringify(payload));
const ack = (id: string) => ({
  userId: owner,
  clientResultId: id,
  activityType: "word_recall",
  completed: true,
  abandoned: false,
  difficulty: 1,
  playedAt: result(1).completedAt,
  accuracyPct: 100,
  score: 100,
  metadata: { wordCount: 3, mistakes: 0, correctCount: 3, recallVersion: 2 },
});
const journal = () => createRecallJournal(owner, () => {});
beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
describe("direct Word Recall", () => {
  it("shows comparable verified practice statistics only when known", () => {
    const state = journal().snapshot();
    expect(recallCopy("es", 3, state).stat).toBeNull();
    state.confirmed = [result(1), result(2), result(3), result(4), result(5, 3, 1), result(6, 4)];
    expect(recallCopy("es", 3, state).stat).toContain("13 de 15");
    state.confirmed[4].metadata = {};
    expect(recallCopy("es", 3, state).stat).toBeNull();
  });
  it("keeps real round counts during migrated practice and caps final feedback", () => {
    const state = journal().snapshot();
    Object.assign(state, recallProgress(owner, [{ ...result(1), level: 5, metadata: { correctCount: 3 } }]));
    expect(recallCopy("es", 3, state)).toMatchObject({ next: true, q: 0 });
    Object.assign(state, recallProgress(owner, [result(4, 6), result(5, 6), result(6, 6)]));
    expect(recallCopy("es", 6, state)).toMatchObject({
      next: false,
      q: 3,
      step: "¡Has completado el último nivel!",
    });
  });
  it("restores user-specific legacy local credit when server history is empty", async () => {
    localStorage.setItem(
      "vyva-memory-game-results",
      JSON.stringify([result(1), { ...result(2, 6), userId: "other" }]),
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => response({ sessions: [] })),
    );
    const a = journal();
    await a.refresh();
    expect(a.snapshot().unlocked).toBe(3);
    expect(a.snapshot().counts[3]).toBe(1);
  });
  it("requires three consecutive perfect rounds at each stage, including after a reset", () => {
    const rows: GameResult[] = [];
    for (let n = 3; n <= 6; n++) {
      expect(recallPolicy.required(n)).toBe(n);
      const i = n * 10;
      rows.push(result(i, n), result(i + 1, n), result(i + 1, n));
      expect(recallProgress(owner, rows).counts[n]).toBe(2);
      const miss = result(i + 2, n, n - 1);
      rows.push(miss);
      expect(recallProgress(owner, rows).counts[n]).toBe(0);
      expect(recallProgress(owner, rows).unlocked).toBe(n);
      rows.push(result(i + 3, n), miss, result(i + 4, n));
      expect(recallProgress(owner, rows).counts[n]).toBe(2);
      expect(recallProgress(owner, rows).unlocked).toBe(n);
      rows.push(result(i + 5, n));
      expect(recallProgress(owner, rows).counts[n]).toBe(3);
      rows.push(result(i + 6, n, 0));
      expect(recallProgress(owner, rows).unlocked).toBe(Math.min(n + 1, 6));
    }
  });
  it("keeps earlier unlocks without carrying old scores into the new streak", () => {
    const old = [1, 2, 3].map((i) => ({
      ...result(i, 3, 2),
      metadata: { correctCount: 2, recallVersion: 1 },
    }));
    expect(recallProgress(owner, old).unlocked).toBe(4);
    expect(recallProgress(owner, old).counts[3]).toBe(0);
    expect(recallProgress(owner, [...old.slice(0, 2), result(5)]).unlocked).toBe(3);
    expect(recallProgress(owner, [result(1), { ...result(2), mistakes: 1 }]).counts[3]).toBe(0);
  });
  it("restores a streak across pages and ignores overlapping deliveries", async () => {
    const history = vi.fn()
      .mockResolvedValueOnce(response({ sessions: [ack("c"), ack("b")], nextCursor: "b" }))
      .mockResolvedValueOnce(response({ sessions: [ack("b"), ack("a")], nextCursor: null }));
    vi.stubGlobal("fetch", history);
    const rows = await loadRecallHistory(owner);
    expect(history.mock.calls[0][0]).toContain("activityType=word_recall");
    expect(history.mock.calls[1][0]).toContain("&cursor=b");
    expect(rows).toHaveLength(3);
    expect(recallProgress(owner, rows).unlocked).toBe(4);
  });
  it("rejects a repeated cursor and retains previously confirmed progress", async () => {
    const history = vi.fn()
      .mockResolvedValueOnce(response({ sessions: [ack("a"), ack("b"), ack("c")] }))
      .mockImplementation(async () => response({ sessions: [ack("d")], nextCursor: "d" }));
    vi.stubGlobal("fetch", history);
    const device = journal();
    await device.refresh();
    await device.refresh();
    expect(device.snapshot()).toMatchObject({ unlocked: 4, offline: true });
    expect(device.snapshot().confirmed).toHaveLength(3);
    expect(history).toHaveBeenCalledTimes(3);
    device.stop();
  });
  it("replays account history in play order after a reload, ignoring interrupted and foreign rounds", async () => {
    const sessions = [1, 2, 3, 4, 5, 3, 6, 7, 8]
      .map((i) => ({
        ...ack("id" + i),
        playedAt: result(i).completedAt,
        completed: i !== 6,
        abandoned: i === 7,
        userId: i === 8 ? "other" : owner,
        score: i === 3 ? 67 : 100,
        accuracyPct: i === 3 ? 67 : 100,
        metadata: { ...ack("").metadata, correctCount: i === 3 ? 2 : 3 },
      }))
      .reverse();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => response({ sessions })),
    );
    const a = journal();
    await a.refresh();
    a.stop();
    expect(journal().snapshot().counts[3]).toBe(2);
    expect(journal().snapshot().unlocked).toBe(3);
    expect(createRecallJournal("other", () => {}).snapshot().counts[3]).toBe(0);
  });
  it("preserves old boundary passes, higher unlocked stages and lower practice", () => {
    const old = { ...result(1), level: 5, metadata: { correctCount: 2 } };
    expect(recallProgress(owner, [old]).unlocked).toBe(4);
    expect(
      recallProgress(owner, [{ ...old, level: 14, accuracy: 20, metadata: {} }, result(5)]).unlocked,
    ).toBe(5);
    expect(
      recallProgress(owner, [{ ...result(6), metadata: { recallVersion: 1, recallUnlocked: 6 } }, result(7)])
        .unlocked,
    ).toBe(6);
    expect(recallProgress("synthetic-b", [old]).unlocked).toBe(3);
  });
  it("keeps a timed-out round across reload and reconciles a retry once", async () => {
    vi.useFakeTimers();
    const mock = vi.fn(async (url: string, options: RequestInit) => {
      if (url.includes("history")) return response({ sessions: [] });
      if (url.includes("auth")) return response({ id: owner });
      return new Promise<Response>((_, reject) =>
        options.signal?.addEventListener("abort", () => reject(Error("timeout"))),
      );
    });
    vi.stubGlobal("fetch", mock);
    const a = journal();
    a.record(result(1));
    await vi.advanceTimersByTimeAsync(4600);
    expect(a.snapshot().pending).toBe(1);
    a.stop();
    const b = journal();
    expect(b.snapshot().counts[3]).toBe(1);
    expect(createRecallJournal("synthetic-b", () => {}).snapshot().pending).toBe(0);
    mock.mockImplementation(async (url) =>
      url.includes("auth") ? response({ id: owner }) : response({ session: ack("round-1") }),
    );
    await Promise.all([b.flush(), b.flush()]);
    expect(b.snapshot().pending).toBe(0);
    expect(mock.mock.calls.filter(([u]) => u.endsWith("/sessions"))).toHaveLength(2);
    expect(journal().snapshot().counts[3]).toBe(1);
  });
  it("reconciles an acknowledged but locally pending round without posting twice", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw Error("offline");
      }),
    );
    const a = journal();
    a.record(result(1));
    await a.flush();
    a.stop();
    const mock = vi.fn(async () =>
      response({ sessions: [ack("round-1"), ack("round-1"), { ...ack("foreign"), userId: "other" }] }),
    );
    vi.stubGlobal("fetch", mock);
    const b = journal();
    await b.refresh();
    expect(b.snapshot().counts[3]).toBe(1);
    expect(b.snapshot().pending).toBe(0);
    expect(mock).toHaveBeenCalledTimes(1);
  });
  it("does not post to another signed-in account", async () => {
    const mock = vi.fn(async () => response({ id: "synthetic-b" }));
    vi.stubGlobal("fetch", mock);
    await expect(postRecall(result(1))).rejects.toThrow("Wrong account");
    expect(mock).toHaveBeenCalledTimes(1);
  });
  it("never credits a lost write and allows a manual retry", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw Error("quota");
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw Error("offline");
      }),
    );
    const a = journal();
    a.record(result(1));
    await a.flush();
    expect(a.snapshot().failed).toBe(1);
    expect(a.snapshot().counts[3]).toBe(0);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url.includes("auth") ? response({ id: owner }) : response({ session: ack("round-1") }),
      ),
    );
    await a.flush();
    expect(a.snapshot().failed).toBe(0);
    expect(a.snapshot().counts[3]).toBe(1);
  });
  for (const language of ["es", "en", "fr", "de", "it", "pt"] as const) {
    it(language + " supplies accessible progress without research links", () => {
      const state = journal().snapshot();
      const { rerender } = render(
        <WordRecallStatus language={language} n={3} state={state} retry={() => {}} setup />,
      );
      expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
      expect(screen.getByRole("status").textContent).not.toMatch(/undefined|\{/);
      expect(screen.queryByRole("link")).toBeNull();
      rerender(<WordRecallStatus language={language} n={6} state={state} retry={() => {}} result />);
      expect(screen.queryByRole("link")).toBeNull();
      expect(screen.getByRole("status").textContent).not.toMatch(/7/);
    });
    it(language + " offers fresh sets and distinct choices in all themes and stages", () => {
      const levels = getGameDefinition("word_recall").levels;
      for (const theme of ["home", "garden", "community", "food", "travel"])
        for (let n = 3; n <= 6; n++) {
          const seen = new Set<string>();
          const history: GameResult[] = [];
          for (let i = 0; i < 4; i++) {
            const { content } = freshRecall(levels, n, theme, language, history, () => 0);
            const { words, distractors, concepts } = content.payload as {
              words: string[];
              distractors: string[];
              concepts: string[];
            };
            expect(new Set([...words, ...distractors]).size).toBe(2 * n + 1);
            seen.add([...concepts].sort().join("/"));
            history.unshift({ ...result(i, n), metadata: { themeId: theme, concepts } });
          }
          expect(seen.size).toBe(4);
        }
    });
  }
});
