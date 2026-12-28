import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const key = "geo_position_cache";

describe("Places location cache", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it("deletes legacy persistent coordinates without reusing them", async () => {
    localStorage.setItem(key, JSON.stringify({ lat: 10, lng: 20, timestamp: Date.now() }));
    const getCurrentPosition = vi.fn();
    vi.stubGlobal("navigator", { geolocation: { getCurrentPosition } });
    const { getGeoPositionSync } = await import("./placesGeoCache");
    expect(getGeoPositionSync()).toBeNull();
    expect(localStorage.getItem(key)).toBeNull();
    expect(getCurrentPosition).toHaveBeenCalledOnce();
  });

  it("keeps fresh coordinates in memory only and expires them after 30 minutes", async () => {
    const getCurrentPosition = vi.fn((success: PositionCallback) => {
      success({ coords: { latitude: 10, longitude: 20 } } as GeolocationPosition);
    });
    vi.stubGlobal("navigator", { geolocation: { getCurrentPosition } });
    const { getGeoPositionSync } = await import("./placesGeoCache");
    expect(getGeoPositionSync()).toBeNull();
    expect(getGeoPositionSync()).toEqual({ lat: 10, lng: 20 });
    expect(localStorage.getItem(key)).toBeNull();
    vi.advanceTimersByTime(30 * 60 * 1000);
    expect(getGeoPositionSync()).toBeNull();
    expect(getCurrentPosition).toHaveBeenCalledTimes(2);
    expect(localStorage.getItem(key)).toBeNull();
    vi.resetModules();
    const reloaded = await import("./placesGeoCache");
    expect(reloaded.getGeoPositionSync()).toBeNull();
  });
});
