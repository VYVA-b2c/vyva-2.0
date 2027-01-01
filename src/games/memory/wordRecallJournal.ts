import { connectionsProgress } from "./connectionsProgress";
import { importReserveKeys, sequenceVault } from "./sequenceVault";
import { numberProgress } from "./numberProgress";
import {visualProgress} from "./visualProgress";
import { useEffect, useMemo, useState } from "react";
import { getToken } from "@/lib/auth";
import {
  resultToSessionPayload,
  sessionToGameResult,
  localStorageAdapter,
} from "./gameStorage";
import {
  recallRows as filterRows,
  roundId,
  recallProgress as words,
} from "./wordRecallProgress";
import type { GameResult } from "./types";

import { sequenceProgress } from "./sequenceProgress";

function makeJournal(
  activity: "sequence_memory" | "word_recall" | "memory_match" | "number_memory" | "association_memory",
  namespace: string,
  recallProgress: typeof words,
) {
  const recallRows = (owner: string, rows: GameResult[]) =>
    filterRows(owner, rows, activity);
  const prefix = (owner: string) => namespace + encodeURIComponent(owner) + ":";
  function store(key: string, value: unknown) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }
  function read(key: string) {
    try {
      return JSON.parse(localStorage.getItem(key) ?? "null");
    } catch {
      return null;
    }
  }
  // Read prior Sequences receipts, but keep new ones out of an older tab's generic uploader.
  const pendingPrefix = (owner: string) =>
    prefix(owner) + (activity === "sequence_memory" ? "bound:" : "pending:");
  const matchesQueue = (owner: string, key: string) =>
    key.startsWith(pendingPrefix(owner)) || key.startsWith(prefix(owner) + "pending:");
  function pending(owner: string) {
    const rows: GameResult[] = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && matchesQueue(owner, k)) {
          const row = read(k);
          if (row?.clientResultId && (k === pendingKey(owner, row) ||
              k === prefix(owner) + "pending:" + roundId(row)))
            rows.push(row);
        }
      }
    } catch {
      /* Storage denied. Keep unsaved work visible. */
    }
    return recallRows(owner, rows);
  }
  const pendingKey = (owner: string, row: GameResult) =>
    pendingPrefix(owner) + roundId(row);
  const cacheKey = (owner: string) => prefix(owner) + "history";
  const cache = (owner: string) => {
    const rows = read(cacheKey(owner));
    return Array.isArray(rows) ? recallRows(owner, rows) : [];
  };

  class ReserveExpired extends Error {}
  async function request(url: string, token: string | null, body?: unknown) {
    if (token !== getToken()) throw Error("Session changed");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    try {
      const response = await fetch(url, {
        method: body ? "POST" : "GET",
        credentials: token ? "omit" : "same-origin",
        cache: "no-store",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: "Bearer " + token } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (response.status === 410 && url === "/api/games/sequences/sessions" &&
          (body as {sequenceReserveUntil?:number})?.sequenceReserveUntil !== undefined &&
          (await response.json()).error === "SEQUENCE_RESERVE_EXPIRED") throw new ReserveExpired();
      if (!response.ok) throw Error("Recall sync unavailable");
      return await response.json();
    } finally {
      clearTimeout(timer);
    }
  }
  async function loadRecallHistory(owner: string) {
    const token = getToken();
    const url =
      "/api/games/history?family=memory&activityType=" +
      activity +
      "&limit=500";
    type Session = Parameters<typeof sessionToGameResult>[0] & {
      abandoned?: boolean;
    };
    const rows: GameResult[] = [];
    const seen = new Set<string>();
    let cursor = "";
    // Do not publish a partial history if any page fails or authentication changes.
    for (;;) {
      const data = await request(
        cursor ? url + "&cursor=" + encodeURIComponent(cursor) : url,
        token,
      );
      if (!Array.isArray(data.sessions) || token !== getToken())
        throw Error("History unavailable");
      for (const session of data.sessions as Session[]) {
        if (
          session.userId === owner &&
          session.activityType === activity &&
          ((activity !== "number_memory" && activity !== "association_memory") || !session.source || session.source === "memory_game" || session.source === "app") &&
          session.completed &&
          !session.abandoned
        )
          rows.push(sessionToGameResult(session, owner));
      }
      if (data.nextCursor == null) return recallRows(owner, rows);
      if (
        typeof data.nextCursor !== "string" ||
        !data.nextCursor ||
        seen.has(data.nextCursor)
      )
        throw Error("Invalid history cursor");
      cursor = data.nextCursor;
      seen.add(cursor);
    }
  }
  async function postRecall(row: GameResult, guard?: () => number | undefined) {
    const token = getToken();
    const account = await request("/api/auth/me", token);
    if (!row.userId || account.id !== row.userId || token !== getToken())
      throw Error("Wrong account");
    const until = guard?.();
    const response = await request(
      activity === "sequence_memory" ? "/api/games/sequences/sessions" : "/api/games/sessions",
      token,
      activity === "association_memory"
        ? { ...resultToSessionPayload(row), expectedConnectionsOwner: row.userId }
        : until === undefined ? resultToSessionPayload(row) : { ...resultToSessionPayload(row), sequenceReserveUntil: until },
    );
    const ack = response.session;
    if (
      ack?.clientResultId !== row.clientResultId ||
      ack.userId !== row.userId ||
      ack.activityType !== activity ||
      !ack.completed ||
      ack.abandoned
    )
      throw Error("Unconfirmed round");
  }
  const inflight = new Map<string, Promise<void>>();
  function send(owner: string, row: GameResult, guard?: () => number | undefined) {
    const key = pendingKey(owner, row);
    const existing = inflight.get(key);
    if (existing) return existing;
    const promise = postRecall(row, guard).finally(() => inflight.delete(key));
    inflight.set(key, promise);
    return promise;
  }

  function createRecallJournal(owner: string, onChange: () => void) {
    let confirmed = cache(owner),
      queue = pending(owner),
      failed: GameResult[] = [];
    let loading = true,
      offline = false,
      active = true;

    let cleanupPending = false;
    const vault = owner && activity === "sequence_memory" &&
      import.meta.env.VITE_SEQUENCE_RESERVE === "true"
      ? sequenceVault(owner, flag => {
          if (cleanupPending !== flag) {
            cleanupPending = flag;
            if (active) notify();
          }
        }) : null;
    let sweepTimer: number | undefined;
    const saving = new Map<string, Promise<void>>();
    let generation = 0;
    let keyRequest: Promise<void> | undefined;
    let keyToken: string | null | undefined;
    function ensureKeys(force=false) {
      const target=vault;
      if(!target || !active)return Promise.reject(Error("Inactive journal"));
      const token=getToken();
      if(keyToken!==token){generation++;target.stop();keyToken=token;keyRequest=undefined;}
      if(keyRequest)return keyRequest;
      if(!force && target.canWrite())return Promise.resolve();
      const start=generation;
      const next=(async()=>{
        const reply=await request("/api/games/sequences/reserve-key",token);
        const keys=await importReserveKeys(owner,reply);
        if(!active||start!==generation||getToken()!==token)throw Error("Session changed");
        target.setKeys(keys);
      })().catch(error=>{
        if(start===generation)target.stop();
        throw error;
      }).finally(()=>{if(keyRequest===next)keyRequest=undefined});
      keyRequest=next;
      return next;
    }
    function persist(row: GameResult) {
      if (!vault) return store(pendingKey(owner, row), row);
      const id = roundId(row);
      vault.track(id);
      if (!active || vault.expired(id)) return false;
      if (!saving.has(id)) {
        const write = ensureKeys().then(()=>{
          if (!active || keyToken!==getToken() || vault.expired(id)) throw Error("Expired or inactive");
          return vault.save(row);
        }).then(async () => {
          if (vault.expired(id)) { await vault.expire(id); return; }
          if (!failed.some(r => roundId(r) === id)) {
            await vault.acknowledge(id);
            return;
          }
          failed = failed.filter(r => roundId(r) !== id);
          queue = recallRows(owner, [row, ...queue]);
          if (active) notify();
        }).catch(() => { /* Memory only. Keep the existing retry warning. */ })
          .finally(() => { saving.delete(id); });
        saving.set(id, write);
      }
      return false;
    }
    function discardExpired(){
      if(!vault)return;
      const keep=(r:GameResult)=>!vault.expired(roundId(r));
      const count=failed.length+queue.length;
      queue=queue.filter(keep);
      failed=failed.filter(keep);
      if(active && count!==queue.length+failed.length)notify();
    }
    async function sweepReserve(){
      if(!vault)return;
      discardExpired();
      await vault.sweep();
    }
    function focusRetry(){
      if(active && vault && document.visibilityState!=="hidden")void refresh();
    }
    function warnBeforeClose(event: BeforeUnloadEvent) {
      if (!active || !failed.length) return;
      event.preventDefault();
      event.returnValue = true;
    }
    function syncWarning() {
      if (activity !== "sequence_memory" || typeof window === "undefined") return;
      if (active && failed.length)
        window.addEventListener("beforeunload", warnBeforeClose);
      else window.removeEventListener("beforeunload", warnBeforeClose);
    }
    function notify() {
      syncWarning();
      onChange();
    }
    function acknowledge(row: GameResult) {
      confirmed = recallRows(owner, [...confirmed, ...cache(owner), row]);
      if (!vault) store(cacheKey(owner), confirmed);
      else void vault.acknowledge(roundId(row));
      queue = queue.filter((r) => roundId(r) !== roundId(row));
      failed = failed.filter((r) => roundId(r) !== roundId(row));
      try {
        localStorage.removeItem(pendingKey(owner, row));
        if (activity === "sequence_memory")
          localStorage.removeItem(prefix(owner) + "pending:" + roundId(row));
      } catch {
        /* Same id will be reconciled. */
      }
      if (active) notify();
    }
    async function flush() {
      queue = recallRows(owner, [...pending(owner), ...queue]);
      if(vault && [...queue,...failed].some(r=>vault.expired(roundId(r)))) {
        try { await sweepReserve(); } catch { cleanupPending=true; if(active)notify(); }
      }
      for (const row of [...failed]) {
        if (persist(row)) {
          queue = recallRows(owner, [row, ...queue]);
          failed = failed.filter((entry) => roundId(entry) !== roundId(row));
          if (active) notify();
        }
      }
      for (const row of [...failed, ...queue]) {
        if (!active) return;
        try {
          const id=roundId(row);
          if(vault?.expired(id))continue;
          const start=generation;
          await send(owner, row, vault ? () => {
            if(!active || start!==generation || vault.expired(id))throw Error("Expired or inactive");
            return vault.deadline(id);
          } : undefined);
          acknowledge(row);
        } catch (error) {
          if (vault && error instanceof ReserveExpired) {
            await vault.expire(roundId(row));
            discardExpired();
          } else if(vault?.expired(roundId(row))){
            discardExpired();
            void vault.sweep().catch(()=>{cleanupPending=true;if(active)notify()});
          }
        }
      }
    }
    async function refresh() {
      if (!owner) {
        loading = false;
        notify();
        return;
      }
      try {
        if (vault) {
          // Prune even when the account key cannot be refreshed.
          try { await sweepReserve(); } catch { cleanupPending = true; }
          try {
            const token = getToken();
            await ensureKeys(true);
            if (!active || getToken() !== token) return;
            const restored = await vault.restore();
            if (!active || token !== getToken()) return;
            queue = recallRows(owner, [...queue, ...restored]);
          } catch { /* A key outage must not prevent an authenticated online save. */ }
        }
        const old = await localStorageAdapter
          .getGameHistory(owner)
          .catch(() => []);
        if (!active) return;
        confirmed = recallRows(owner, [...confirmed, ...old]);
        const remote = await loadRecallHistory(owner);
        if (!active) return;
        offline = false;
        confirmed = recallRows(owner, [
          ...confirmed,
          ...cache(owner),
          ...remote,
        ]);
        if (!vault) store(cacheKey(owner), confirmed);
        const ids = new Set(remote.map(roundId));
        for (const row of [...queue, ...failed])
          if (ids.has(roundId(row))) acknowledge(row);
      } catch {
        offline = true;
      } finally {
        if (active) {
          loading = false;
          notify();
          void flush();
        }
      }
    }
    return {
      refresh,
      flush,
      stop() {
        active = false;
        if (vault) {
          generation++;
          keyRequest=undefined;
          window.removeEventListener("focus", focusRetry);
          window.removeEventListener("pageshow", focusRetry);
          document.removeEventListener("visibilitychange", focusRetry);
          window.clearInterval(sweepTimer);
          vault.stop();
        }
        syncWarning();
      },
      start() {
        active = true;
        if (vault) {
          window.addEventListener("focus", focusRetry);
          window.addEventListener("pageshow", focusRetry);
          document.addEventListener("visibilitychange", focusRetry);
          window.clearInterval(sweepTimer);
          sweepTimer = window.setInterval(() => {
            void sweepReserve().catch(() => { cleanupPending = true; if (active) notify(); });
          }, 60000);
        }
        syncWarning();
        void refresh();
      },
      record(row: GameResult) {
        if (
          row.userId !== owner ||
          !owner ||
          !row.clientResultId ||
          row.gameType !== activity
        )
          return;
        if (vault?.expired(roundId(row))) return;
        if (persist(row))
          queue = recallRows(owner, [row, ...queue]);
        else failed = recallRows(owner, [row, ...failed]);
        notify();
        void flush();
      },
      snapshot() {
        const progress = recallProgress(owner, [...confirmed, ...queue]);
        return {
          ...progress,
          loading,
          offline: offline || cleanupPending,
          cleanupPending,
          pending: queue.length,
          failed: failed.length,
          confirmed,
        };
      },
    };
  }

  function useRecallJournal(owner: string | null) {
    const [, render] = useState(0);
    const journal = useMemo(
      () =>
        owner ? createRecallJournal(owner, () => render((n) => n + 1)) : null,
      [owner],
    );
    useEffect(() => {
      if (!journal) return;
      journal.start();
      const retry = () => void journal.refresh();
      const sync = (event: StorageEvent) => {
        if (
          event.key && matchesQueue(owner!, event.key) &&
          event.newValue === null
        )
          retry();
      };
      window.addEventListener("online", retry);
      window.addEventListener("storage", sync);
      return () => {
        journal.stop();
        window.removeEventListener("online", retry);
        window.removeEventListener("storage", sync);
      };
    }, [journal, owner]);
    return journal;
  }

  return {
    loadRecallHistory,
    postRecall,
    createRecallJournal,
    useRecallJournal,
  };
}
export const {
  loadRecallHistory,
  postRecall,
  createRecallJournal,
  useRecallJournal,
} = makeJournal("word_recall", "vyva.recall.v1.", words);
export const {
  postRecall: postSequence,
  loadRecallHistory: loadSequenceHistory,
  createRecallJournal: createSequenceJournal,
  useRecallJournal: useSequenceJournal,
} = makeJournal("sequence_memory", "vyva.sequence.v1.", sequenceProgress);
export const {useRecallJournal:useVisualJournal, createRecallJournal:createVisualJournal,postRecall:postVisual,loadRecallHistory:loadVisualHistory}=makeJournal("memory_match","vyva.visual.v1.",visualProgress);
export const {
  postRecall: postNumber,
  loadRecallHistory: loadNumberHistory,
  createRecallJournal: createNumberJournal,
  useRecallJournal: useNumberJournal,
} = makeJournal("number_memory", "vyva.number.forward.v1.", numberProgress);

export const {
  createRecallJournal: createConnectionsJournal,
  useRecallJournal: useConnectionsJournal,
} = makeJournal("association_memory", "vyva.connections.streak.v1.", connectionsProgress);
