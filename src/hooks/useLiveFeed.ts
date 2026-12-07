import { useCallback, useEffect, useRef, useState } from "react";
import { POLL_INTERVAL_MS } from "../../shared/brainCoachDashboard";

/**
 * Bounded polling for the live view. The project has no usable realtime channel
 * (RLS carries zero policies by design, so clients cannot subscribe to tables),
 * so the server aggregates and the client polls: an authorised initial snapshot,
 * then refreshes every POLL_INTERVAL_MS. Each response is a full, server-computed
 * state, which makes reconciliation after a reconnect trivial: the next success
 * replaces everything. Responses older than the one already applied (out-of-order
 * delivery) are ignored. A repeated identical response changes nothing.
 */
export type FeedStatus = "loading" | "live" | "reconnecting" | "paused" | "stopped";
export interface FeedSnapshot { generatedAt: string; cursor: number }

export const MAX_FAILURES = 8;
export const backoffMs = (failures: number, base = POLL_INTERVAL_MS) => Math.min(base * 2 ** Math.min(failures, 3), 60_000);

export function useLiveFeed<T extends FeedSnapshot>(fetcher: (signal: AbortSignal) => Promise<T>, resetKey: string, base = POLL_INTERVAL_MS) {
  const [data, setData] = useState<T | null>(null);
  const [status, setStatus] = useState<FeedStatus>("loading");
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [error, setError] = useState<string | null>(null);
  const applied = useRef(0);
  const failures = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const ctl = useRef<AbortController>();
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const stopped = useRef(false);

  const tick = useCallback(async () => {
    clearTimeout(timer.current);
    if (stopped.current) return;
    if (typeof document !== "undefined" && document.hidden) { setStatus("paused"); return; }
    ctl.current?.abort();
    const c = new AbortController(); ctl.current = c;
    try {
      const next = await fetcherRef.current(c.signal);
      if (c.signal.aborted) return;
      failures.current = 0; setError(null);
      const at = Date.parse(next.generatedAt);
      if (at >= applied.current) {
        applied.current = at;
        setData((prev) => (prev && prev.generatedAt === next.generatedAt && prev.cursor === next.cursor ? prev : next));
      }
      setLastUpdated(new Date()); setStatus("live");
      timer.current = setTimeout(tick, base);
    } catch (e) {
      if (c.signal.aborted) return;
      failures.current += 1;
      setError(e instanceof Error ? e.message : "Connection problem");
      if (failures.current >= MAX_FAILURES) { setStatus("stopped"); return; }
      setStatus("reconnecting");
      timer.current = setTimeout(tick, backoffMs(failures.current, base));
    }
  }, [base]);

  useEffect(() => {
    stopped.current = false; applied.current = 0; failures.current = 0; setData(null); setStatus("loading");
    void tick();
    const onVis = () => { if (!document.hidden) void tick(); else { clearTimeout(timer.current); setStatus("paused"); } };
    document.addEventListener("visibilitychange", onVis);
    return () => { stopped.current = true; clearTimeout(timer.current); ctl.current?.abort(); document.removeEventListener("visibilitychange", onVis); };
  }, [resetKey, tick]);

  const retry = useCallback(() => { failures.current = 0; stopped.current = false; setStatus("loading"); void tick(); }, [tick]);
  return { data, status, lastUpdated, error, retry };
}
