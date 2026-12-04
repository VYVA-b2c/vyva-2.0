import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { backoffMs, MAX_FAILURES, useLiveFeed } from "./useLiveFeed";

const snap = (at: string, cursor: number, extra = {}) => ({ generatedAt: at, cursor, ...extra });
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("useLiveFeed", () => {
  it("applies the first snapshot and reports live", async () => {
    const f = vi.fn().mockResolvedValue(snap("2026-12-01T10:00:00Z", 1));
    const { result } = renderHook(() => useLiveFeed(f, "k", 1000));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(result.current.status).toBe("live"); expect(result.current.data?.cursor).toBe(1);
  });
  it("ignores an older (out-of-order) response and keeps identical data referentially stable", async () => {
    const f = vi.fn()
      .mockResolvedValueOnce(snap("2026-12-01T10:00:10Z", 2))
      .mockResolvedValueOnce(snap("2026-12-01T10:00:05Z", 1))
      .mockResolvedValueOnce(snap("2026-12-01T10:00:10Z", 2));
    const { result } = renderHook(() => useLiveFeed(f, "k", 1000));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    const first = result.current.data;
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(result.current.data?.cursor).toBe(2);
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(result.current.data).toBe(first);
  });
  it("shows reconnecting on failure and reconciles to the next full snapshot", async () => {
    const f = vi.fn()
      .mockResolvedValueOnce(snap("2026-12-01T10:00:00Z", 1))
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(snap("2026-12-01T10:01:00Z", 9));
    const { result } = renderHook(() => useLiveFeed(f, "k", 1000));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(result.current.status).toBe("reconnecting"); expect(result.current.data?.cursor).toBe(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(backoffMs(1, 1000)); });
    expect(result.current.status).toBe("live"); expect(result.current.data?.cursor).toBe(9);
  });
  it("stops after the failure bound and retry restarts", async () => {
    const f = vi.fn().mockRejectedValue(new Error("down"));
    const { result } = renderHook(() => useLiveFeed(f, "k", 100));
    await act(async () => { await vi.advanceTimersByTimeAsync(10 * 60_000); });
    expect(result.current.status).toBe("stopped"); expect(f).toHaveBeenCalledTimes(MAX_FAILURES);
    f.mockResolvedValue(snap("2026-12-01T10:00:00Z", 1));
    await act(async () => { result.current.retry(); await vi.advanceTimersByTimeAsync(0); });
    expect(result.current.status).toBe("live");
  });
});
