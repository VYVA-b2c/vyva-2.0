import express from "express";
import request from "supertest";
import { afterEach, expect, it, vi } from "vitest";
import { getVyvaHealthCallingDiagnostic } from "./vyvaHealthCallingDiagnostic.js";

const app = express();
app.get("/diagnostic", getVyvaHealthCallingDiagnostic);
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it("uses the existing VYVA Health token only for the fixed, read-only Meta endpoint", async () => {
  vi.stubEnv("META_VYVA_HEALTH_ACCESS_TOKEN", "test-token");
  const fetch = vi.fn(async () => Response.json({ calling: { status: "DISABLED", call_icon_visibility: "DISABLE_ALL", sip: { secret: "private" } } }));
  vi.stubGlobal("fetch", fetch);
  const response = await request(app).get("/diagnostic?phone_id=anything");
  expect(response.headers["cache-control"]).toBe("no-store");
  expect(response.body).toEqual({ settingsReadable: true, callingStatus: "DISABLED", callIconVisibility: "DISABLE_ALL" });
  expect(fetch).toHaveBeenCalledExactlyOnceWith("https://graph.facebook.com/v27.0/1415540394986232/settings", expect.objectContaining({
    method: "GET", headers: { Authorization: "Bearer test-token" }, redirect: "error",
  }));
});

it("returns a sanitized Meta error code without forwarding the provider response", async () => {
  vi.stubEnv("META_VYVA_HEALTH_ACCESS_TOKEN", "test-token");
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: { code: 190, message: "private diagnostic" } }, { status: 401 })));
  const response = await request(app).get("/diagnostic");
  expect(response.status).toBe(502);
  expect(response.body).toEqual({ settingsReadable: false, metaHttpStatus: 401, metaCode: 190 });
});
