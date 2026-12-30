import { afterEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";
import { signLegacyConciergeToolToken, verifyLegacyConciergeToolToken } from "../lib/legacyConciergeToolAuth.js";
import { legacyConciergeToolAuthHandler } from "./legacyConciergeToolAuth.js";

function request(token?: string, userId = "qa-user") {
  const req = {
    body: { user_id: userId },
    get: (name: string) => name === "authorization" && token ? `Bearer ${token}` : undefined,
  } as unknown as Request;
  const res = {
    set: vi.fn(),
    sendStatus: vi.fn(),
  } as unknown as Response;
  return { req, res };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("legacy concierge tool authorization", () => {
  it("permits only the authenticated user bound to the capability", async () => {
    vi.stubEnv("JWT_SECRET", "test-only-concierge-signing-key");
    const token = await signLegacyConciergeToolToken("qa-user");
    const own = request(token);
    await legacyConciergeToolAuthHandler(own.req, own.res);
    expect(own.res.sendStatus).toHaveBeenCalledWith(204);

    const other = request(token, "someone-else");
    await legacyConciergeToolAuthHandler(other.req, other.res);
    expect(other.res.sendStatus).toHaveBeenCalledWith(403);
  });

  it("rejects missing, invalid, expired and wrong-key capabilities", async () => {
    vi.stubEnv("JWT_SECRET", "test-only-concierge-signing-key");
    vi.useFakeTimers();
    const token = await signLegacyConciergeToolToken("qa-user");

    const missing = request();
    await legacyConciergeToolAuthHandler(missing.req, missing.res);
    expect(missing.res.sendStatus).toHaveBeenCalledWith(401);

    expect(await verifyLegacyConciergeToolToken("invalid")).toBeNull();
    vi.stubEnv("JWT_SECRET", "different-test-signing-key");
    expect(await verifyLegacyConciergeToolToken(token)).toBeNull();

    vi.stubEnv("JWT_SECRET", "test-only-concierge-signing-key");
    vi.advanceTimersByTime(16 * 60 * 1000);
    expect(await verifyLegacyConciergeToolToken(token)).toBeNull();
  });

  it("does not produce a normal login token", async () => {
    vi.stubEnv("JWT_SECRET", "test-only-concierge-signing-key");
    const { jwtVerify } = await import("jose");
    const capability = await signLegacyConciergeToolToken("qa-user");
    await expect(jwtVerify(capability, new TextEncoder().encode("test-only-concierge-signing-key"))).rejects.toThrow();
  });

  it("fails closed at the Edge Function and permits only verified requests", async () => {
    vi.stubGlobal("Deno", {
      env: { get: (name: string) => name === "SUPABASE_URL" ? "https://example.test" : "test-service-role" },
    });
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    const edgeHelperPath = "../../supabase/functions/_shared/concierge-tools.ts";
    const { routeTool } = await import(edgeHelperPath);
    const handler = vi.fn(async () => new Response("ok"));
    const toolRequest = (token?: string) => new Request("https://example.test/tool", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { "x-vyva-concierge-token": token } : {}),
      },
      body: JSON.stringify({ user_id: "qa-user" }),
    });

    expect((await routeTool(toolRequest(), handler)).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(handler).not.toHaveBeenCalled();

    fetchMock.mockResolvedValueOnce(new Response(null, { status: 403 }));
    expect((await routeTool(toolRequest("wrong-user-capability"), handler)).status).toBe(401);
    expect(handler).not.toHaveBeenCalled();

    fetchMock.mockRejectedValueOnce(new Error("network unavailable"));
    expect((await routeTool(toolRequest("test-capability"), handler)).status).toBe(503);
    expect(handler).not.toHaveBeenCalled();

    expect((await routeTool(toolRequest("test-capability"), handler)).status).toBe(200);
    expect(handler).toHaveBeenCalledWith({ user_id: "qa-user" });
  });
});
