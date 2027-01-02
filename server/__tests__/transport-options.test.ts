import { describe, expect, it, vi } from "vitest";
import { resolveTransportOptions, transportMarketRegistry, type TransportResolverDeps } from "../services/transportOptions.js";

// All resolver dependencies are injected. Fail closed if a database path is used.
vi.mock("../db.js", () => ({ pool: { query: vi.fn(() => { throw new Error("Unexpected database access"); }) } }));

const madridProfile = {
  address_line_1: "Calle Luna 1",
  city: "Madrid",
  region: "Madrid",
  postcode: "28001",
  country_code: "ES",
};

function deps(overrides: TransportResolverDeps = {}): TransportResolverDeps {
  return {
    loadProfile: vi.fn(async () => madridProfile),
    loadSavedProviders: vi.fn(async () => []),
    searchLocalProviders: vi.fn(async () => []),
    ...overrides,
  };
}

describe("transport options resolver", () => {
  it("prioritizes a saved trusted transport provider", async () => {
    const result = await resolveTransportOptions("user-1", {
      destination: { address: "Hospital Universitario La Paz, Madrid" },
      requestedTime: "now",
      purpose: "medical",
    }, deps({
      loadSavedProviders: vi.fn(async () => [{
        id: "provider-1",
        name: "Radio Taxi Familiar",
        phone: "+34 612 345 678",
        email: "taxi@example.com",
        whatsapp: "+34 612 345 679",
        booking_url: "https://taxi.example/book",
        preferred_channel: "whatsapp",
        address: "Madrid",
        maps_url: "https://maps.example/taxi",
        notes: "Trusted taxi",
        category: "taxi",
      }]),
      searchLocalProviders: vi.fn(async () => [{
        name: "City Taxi",
        phone: "+34 600 000 000",
        address: "Madrid",
        maps_url: "https://maps.example/city",
        place_id: "city-taxi",
      }]),
    }));

    expect(result.options[0]).toMatchObject({
      kind: "saved_provider",
      label: "Radio Taxi Familiar",
      phone: "+34 612 345 678",
      email: "taxi@example.com",
      whatsapp: "+34 612 345 679",
      bookingUrl: "https://taxi.example/book",
      preferredChannel: "whatsapp",
      actions: ["open_url", "call_phone", "draft_message", "start_concierge_action"],
    });
    expect(result.disclaimers.join(" ")).toContain("No ride is booked or requested");
  });

  it("returns a configured ride app in a known market", async () => {
    const result = await resolveTransportOptions("user-1", {
      pickup: { address: "Calle Luna 1, Madrid" },
      destination: { address: "Clinica Centro, Madrid" },
    }, deps());

    expect(result.market).toMatchObject({ countryCode: "ES", city: "Madrid" });
    expect(result.options).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: "ride_app",
        providerName: "FREENOW",
        actions: ["open_url"],
      }),
    ]));
  });

  it("adds trip coordinates only to the exact approved Uber HTTPS host", async () => {
    const result = await resolveTransportOptions("user-1", {
      pickup: { lat: 10, lng: 20 },
      destination: { address: "Example clinic" },
    }, deps({
      loadProfile: vi.fn(async () => ({ ...madridProfile, country_code: "US" })),
    }));
    const url = new URL(result.options.find((item) => item.kind === "ride_app")!.url!);
    expect(url.origin).toBe("https://m.uber.com");
    expect(url.searchParams.get("pickup[latitude]")).toBe("10");
    expect(url.searchParams.get("dropoff[formatted_address]")).toBe("Example clinic");
  });

  it.each([
    "https://m.uber.com.example.test/ul/",
    "https://example.test/uber.com",
    "https://m.uber.com@example.test/ul/",
    "http://m.uber.com/ul/",
    "https://m.uber.com:444/ul/",
  ])("rejects unapproved transport URL %s without losing fallback", async (url) => {
    const config = transportMarketRegistry.find((item) => item.id === "uber-us")!;
    const original = config.url;
    config.url = url;
    try {
      const result = await resolveTransportOptions("user-1", {
        destination: { address: "Example clinic" },
      }, deps({
        loadProfile: vi.fn(async () => ({ ...madridProfile, country_code: "US" })),
      }));
      expect(result.options.some((item) => item.kind === "ride_app")).toBe(false);
      expect(result.options.some((item) => item.kind === "concierge_manual")).toBe(true);
    } finally {
      config.url = original;
    }
  });

  it("falls back to manual Concierge help in an unknown market", async () => {
    const result = await resolveTransportOptions("user-1", {
      destination: { address: "Local clinic" },
    }, deps({
      loadProfile: vi.fn(async () => ({
        address_line_1: "Avenue Hassan II",
        city: "Tangier",
        region: "Tangier-Tetouan",
        postcode: "90000",
        country_code: "MA",
      })),
    }));

    expect(result.fallbackReason).toBe("local_provider_search_empty");
    expect(result.options).toEqual([
      expect.objectContaining({
        kind: "concierge_manual",
        actions: ["draft_message", "start_concierge_action"],
      }),
    ]);
  });

  it("returns a clear fallback when pickup and destination context are missing", async () => {
    const searchLocalProviders = vi.fn(async () => []);
    const result = await resolveTransportOptions("user-1", {}, deps({
      loadProfile: vi.fn(async () => null),
      searchLocalProviders,
    }));

    expect(result.fallbackReason).toBe("pickup_or_destination_needed");
    expect(searchLocalProviders).not.toHaveBeenCalled();
    expect(result.options[0]).toMatchObject({ kind: "concierge_manual" });
  });

  it("keeps Concierge fallback when local provider search fails", async () => {
    const result = await resolveTransportOptions("user-1", {
      destination: { address: "Clinic" },
    }, deps({
      searchLocalProviders: vi.fn(async () => {
        throw new Error("places down");
      }),
    }));

    expect(result.fallbackReason).toBe("local_provider_search_failed");
    expect(result.options).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "concierge_manual" }),
    ]));
  });
});
