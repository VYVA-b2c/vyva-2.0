import { it, expect, vi, afterEach } from "vitest";
import {
  freshPattern,
  sequenceLevel,
  sequenceProgress,
} from "./sequenceProgress";
import { createSequenceJournal } from "./wordRecallJournal";
import type { GameResult } from "./types";
const row = (i: number, n = 3, perfect = true): GameResult => ({
  userId: "A",
  clientResultId: "id" + i,
  gameType: "sequence_memory",
  language: "en",
  level: sequenceLevel(n),
  variantId: "variant",
  cognitiveDomain: "attention",
  accuracy: perfect ? 100 : 50,
  score: perfect ? 100 : 50,
  mistakes: perfect ? 0 : 1,
  durationSeconds: 10,
  completedAt: new Date(1700000000000 + i * 1000).toISOString(),
  metadata: { sequenceVersion: 1, steps: n, correctCount: perfect ? n : 1 },
});
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});
it("deduplicates retries, resets only completed misses and ignores foreign or interrupted games", () => {
  const history: GameResult[] = [];
  let i = 0;
  for (let n = 3; n <= 8; n++) {
    for (const count of [1, 2, 0, 1, 2, 3]) {
      const r = row(++i, n, count !== 0);
      history.push(
        r,
        r,
        { ...row(++i, n, false), userId: "B" },
        { ...row(++i, n, false), metadata: { abandoned: true } },
      );
      const p = sequenceProgress("A", history);
      expect(p.counts[n]).toBe(count);
      expect(p.unlocked).toBe(Math.min(8, n + Number(count === 3)));
    }
  }
  expect(
    sequenceProgress("A", [
      ...history,
      {
        ...row(++i, 8, false),
        metadata: { sequenceVersion: 1, reverse: true },
      },
    ]).counts[8],
  ).toBe(3);
});
it("keeps historical unlocks without seeding a streak", () => {
  const old = { ...row(1), level: 12, metadata: undefined };
  expect(sequenceProgress("A", [old])).toMatchObject({ unlocked: 7 });
  expect(sequenceProgress("A", [old]).counts.every((c) => !c)).toBe(true);
  expect(sequenceProgress("A", [{ ...old, level: 20 }]).unlocked).toBe(8);
});
it("avoids recent patterns even with deterministic randomness", () => {
  const rows: GameResult[] = [];
  for (let i = 0; i < 13; i++) {
    const pattern = freshPattern(3, rows, "", () => 0);
    expect(rows.some((r) => r.metadata?.pattern === pattern)).toBe(false);
    rows.unshift({ ...row(i), metadata: { steps: 3, pattern } });
  }
});
it("retains a pending sequence only for its owner and reconciles the acknowledgment", async () => {
  let offline = true;
  vi.stubGlobal("fetch", async (path: string, options: RequestInit) => {
    if (offline) throw Error("offline");
    if (path === "/api/auth/me") return Response.json({ id: "A" });
    if (path.includes("history"))
      return Response.json({ sessions: [], nextCursor: null });
    return Response.json({
      session: { ...JSON.parse(String(options.body)), userId: "A" },
    });
  });
  const a = createSequenceJournal("A", () => {});
  a.record(row(1));
  await a.flush();
  a.stop();
  expect(createSequenceJournal("B", () => {}).snapshot().pending).toBe(0);
  const reload = createSequenceJournal("A", () => {});
  expect(reload.snapshot().pending).toBe(1);
  offline = false;
  await reload.flush();
  expect(reload.snapshot().pending).toBe(0);
  expect(reload.snapshot().counts[3]).toBe(1);
});

it("retains the original Sequences receipt across profile conflicts and mismatched acknowledgements", async () => {
  let player = "A";
  let outcome = "changed";
  const posts: { path:string; owner:string; id:string }[] = [];
  vi.stubGlobal("fetch", async (path:string, init:RequestInit) => {
    if (path === "/api/auth/me") return Response.json({ id:player });
    if (path.includes("history")) return Response.json({sessions:[], nextCursor:null});
    const body = JSON.parse(String(init.body));
    posts.push({path, owner:body.expectedSequenceOwner, id:body.clientResultId});
    if (outcome === "changed") return Response.json({error:"SEQUENCE_PLAYER_CHANGED"}, {status:409});
    return Response.json({session:{...body, userId:outcome}});
  });
  const a = createSequenceJournal("A", () => {});
  a.record(row(71));
  await a.flush();
  expect(a.snapshot().pending).toBe(1);
  const attempts = posts.length;
  expect(attempts).toBeGreaterThan(0);
  player = "B";
  await a.flush();
  expect(posts).toHaveLength(attempts);
  const b = createSequenceJournal("B", () => {});
  expect(b.snapshot().pending).toBe(0);
  b.stop();
  player = "A";
  outcome = "B";
  await a.flush();
  expect(a.snapshot().pending).toBe(1);
  outcome = "A";
  await a.flush();
  expect(a.snapshot().pending).toBe(0);
  expect(a.snapshot().counts[3]).toBe(1);
  expect(posts.length).toBeGreaterThanOrEqual(attempts + 2);
  for (const post of posts) expect(post).toEqual({path:"/api/games/sequences/sessions", owner:"A", id:"id71"});
  a.stop();
});
