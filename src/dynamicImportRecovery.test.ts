import { describe, expect, it, vi } from "vitest";
import { recoverFromVitePreloadError } from "./dynamicImportRecovery";

function createStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  };
}

describe("dynamic import recovery", () => {
  it("reloads once when Vite reports an obsolete lazy-loaded chunk", () => {
    const storage = createStorage();
    const reload = vi.fn();
    const firstEvent = new Event("vite:preloadError", { cancelable: true });

    expect(recoverFromVitePreloadError(firstEvent, {
      buildToken: "index-current.js",
      reload,
      storage,
    })).toBe(true);
    expect(firstEvent.defaultPrevented).toBe(true);
    expect(reload).toHaveBeenCalledOnce();

    const repeatedEvent = new Event("vite:preloadError", { cancelable: true });
    expect(recoverFromVitePreloadError(repeatedEvent, {
      buildToken: "index-current.js",
      reload,
      storage,
    })).toBe(false);
    expect(repeatedEvent.defaultPrevented).toBe(false);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("allows a recovery attempt for a later build", () => {
    const storage = createStorage();
    const reload = vi.fn();

    recoverFromVitePreloadError(new Event("vite:preloadError", { cancelable: true }), {
      buildToken: "index-old.js",
      reload,
      storage,
    });
    recoverFromVitePreloadError(new Event("vite:preloadError", { cancelable: true }), {
      buildToken: "index-new.js",
      reload,
      storage,
    });

    expect(reload).toHaveBeenCalledTimes(2);
  });
});
