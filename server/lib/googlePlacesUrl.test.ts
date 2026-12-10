import { describe, expect, it } from "vitest";
import { googlePlaceDetailsUrl } from "./googlePlacesUrl.js";

describe("googlePlaceDetailsUrl", () => {
  it("builds a fixed-origin details URL", () => {
    const url = googlePlaceDetailsUrl("ChIJN1t_tDeuEmsRUsoyG83frY4", "displayName,id");

    expect(url?.origin).toBe("https://places.googleapis.com");
    expect(url?.pathname).toBe("/v1/places/ChIJN1t_tDeuEmsRUsoyG83frY4");
    expect(url?.searchParams.get("fields")).toBe("displayName,id");
  });

  it.each([
    "",
    "../places/other",
    "//evil.example/path",
    "place?fields=all",
    "place#fragment",
    "place%2Fother",
    "a".repeat(513),
  ])("rejects a place ID that could alter the request target: %s", (placeId) => {
    expect(googlePlaceDetailsUrl(placeId, "displayName")).toBeNull();
  });
});
