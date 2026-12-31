import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { setLanguage } from "@/i18n";
import { getGameHistory } from "./gameStorage";
import MemoryGameRunner from "./MemoryGameRunner";
import { content } from "./connectionsProgress";
import { COPY } from "./ConnectionsGame";
it.each(["fr", "de", "pt", "it", "es", "en"] as const)(
  "plays the standalone Connections journey in %s",
  async (lang) => {
    setLanguage(lang);
    localStorage.clear();
    window.scrollTo = vi.fn();
    vi.mocked(getGameHistory).mockResolvedValue([]);
    const rows: Record<string, unknown>[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (url === "/api/auth/me") return Response.json({ id: "user-1" });
      if (
        url.startsWith(
          "/api/games/history?family=memory&activityType=association_memory",
        )
      )
        return Response.json({ sessions: rows.slice().reverse() });
      if (url !== "/api/games/sessions") throw Error(url);
      const session = { ...JSON.parse(String(init?.body)), userId: "user-1" };
      rows.push(session);
      return Response.json({ session });
    });
    const t = content[lang],
      c = COPY[lang];
    const click = (label: string) => {
      const b = Array.from(document.querySelectorAll("button")).find(
        (b) => b.textContent === label,
      );
      if (!b)
        throw Error(label + " " + document.body.textContent?.slice(0, 120));
      fireEvent.click(b);
    };
    const load = () =>
      renderMemoryGame(
        rows.length
          ? "/brain-coach/activity/association_memory"
          : "/memory-games/association_memory?level=20&variant=association_memory-l20-v1",
      );
    try {
      let page = load();
      fireEvent.click(await screen.findByTestId("connections-begin"));
      page.unmount();
      expect(rows).toHaveLength(0);
      page = load();
      for (let stage = 1; stage <= 5; stage++) {
        for (const [i, q] of [1, 2, 0, 1, 2, 3].entries()) {
          await screen.findByTestId("connections-begin");
          expect(screen.getByText(t.level + " " + stage + " / 5")).toBeTruthy();
          const people = Array.from(document.querySelectorAll("article"), (a) =>
            Array.from(a.querySelectorAll("h3,p"), (n) => n.textContent!),
          );
          expect(people.length).toBe([0, 3, 3, 4, 5, 5][stage]);
          click(c.startRecall);
          const nums = Array.from(document.querySelectorAll("button"))
            .map((n) => Number(n.textContent))
            .filter((n) => n > 0)
            .sort((a, b) => a - b);
          expect(nums).toHaveLength([0, 0, 3, 4, 4, 5][stage]);
          for (const n of nums) click(String(n));
          for (let k = 0; k < stage + 2; k++) {
            const h = document.querySelector("h2")!.textContent!;
            if (k === 0 && !q) {
              click(c.notSure);
              continue;
            }
            let answer = "";
            for (const person of people)
              for (let f = 1; f < person.length; f++) {
                if (h === t.prompts[2 * f - 2].replace("#", person[0]))
                  answer = person[f];
                if (h === t.prompts[2 * f - 1] + person[f]) answer = person[0];
              }
            expect(answer, h).toBeTruthy();
            click(answer);
          }
          await screen.findByRole("dialog");
          await act(async () => {});
          expect(screen.getByRole("progressbar")).toHaveAttribute(
            "aria-valuenow",
            String(q),
          );
          expect(rows.at(-1)).toMatchObject({
            language: lang,
            expectedConnectionsOwner: "user-1",
            difficulty: stage,
            activityType: "association_memory",
            completed: true,
          });
          click(
            q === 3 && stage < 5 ? c.nextLevel + " · " + (stage + 1) : t.again,
          );
          if (i === 0 || i === 2 || i === 5) {
            page.unmount();
            localStorage.clear();
            page = load();
          }
        }
      }
      await screen.findByTestId("connections-begin");
      expect(screen.getByRole("progressbar")).toHaveAttribute(
        "aria-valuenow",
        "3",
      );
      expect(rows).toHaveLength(30);
      expect(new Set(rows.map((r) => r.clientResultId)).size).toBe(30);
      page.unmount();
    } finally {
      vi.unstubAllGlobals();
      localStorage.clear();
    }
  },
  40000,
);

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
  const actual =
    await vi.importActual<typeof import("./gameStorage")>("./gameStorage");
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
        <Route
          path="/brain-coach/activity/:activityId"
          element={<MemoryGameRunner forcedGameType="association_memory" />}
        />
      </Routes>
    </MemoryRouter>,
  );
}
