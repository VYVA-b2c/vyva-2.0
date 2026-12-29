const LEGACY_GEO_CACHE_KEY = "geo_position_cache";
const GEO_CACHE_TTL_MS = 30 * 60 * 1000;

interface GeoCacheEntry { lat: number; lng: number; timestamp: number }

// Keep precise coordinates only in the current page's memory, never in
// persistent browser storage. Clear legacy data instead of reusing it.
let cached: GeoCacheEntry | null = null;

export function getGeoPositionSync(): { lat: number; lng: number } | null {
  try {
    localStorage.removeItem(LEGACY_GEO_CACHE_KEY);
  } catch {
    // Storage may be unavailable; location bias remains optional.
  }

  if (cached && Date.now() - cached.timestamp < GEO_CACHE_TTL_MS) {
    return { lat: cached.lat, lng: cached.lng };
  }
  cached = null;

  if (navigator.geolocation) {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        cached = { lat: pos.coords.latitude, lng: pos.coords.longitude, timestamp: Date.now() };
      },
      () => {},
      { timeout: 10000, maximumAge: GEO_CACHE_TTL_MS },
    );
  }
  return null;
}
