const GOOGLE_PLACES_ORIGIN = "https://places.googleapis.com";
const GOOGLE_PLACE_ID_PATTERN = /^[A-Za-z0-9_-]{1,512}$/;

export function googlePlaceDetailsUrl(placeId: unknown, fields: string): URL | null {
  if (typeof placeId !== "string" || !GOOGLE_PLACE_ID_PATTERN.test(placeId)) {
    return null;
  }

  const url = new URL(`${GOOGLE_PLACES_ORIGIN}/v1/places/`);
  url.pathname += encodeURIComponent(placeId);
  url.searchParams.set("fields", fields);

  return url.origin === GOOGLE_PLACES_ORIGIN ? url : null;
}
