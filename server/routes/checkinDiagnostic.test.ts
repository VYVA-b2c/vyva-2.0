import { afterEach, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import type { Request, Response as ExpressResponse } from "express";
const { query, verifyProject } = vi.hoisted(() => ({
  query: vi.fn(),
  verifyProject: vi.fn(),
}));
vi.mock("../db.js", () => ({ pool: { query } }));
vi.mock("../memory/production.js", () => ({ verifyProject }));
import { checkinDiagnostic } from "./checkinDiagnostic.js";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});
it("registers the diagnostic only behind both admin checks", () => {
  const routes = readFileSync("server/index.ts", "utf8")
    .split("\n")
    .filter((x) => x.includes("/voice/checkin-diagnostic"));
  expect(routes).toEqual([
    'app.post("/api/admin/voice/checkin-diagnostic", rateLimit({ windowMs: 60000, limit: 6 }), authMiddleware, requireAdminUser, checkinDiagnostic);',
  ]);
});
it.each([
  [200, "visible"],
  [401, "rejected"],
  [403, "restricted"],
  [429, "unknown"],
])("safe metadata check %i", async (status, model) => {
  for (const [k, v] of Object.entries({
    CHECKIN_MEMORY_ENABLED: "true",
    CHECKIN_MEMORY_WRITER_ENABLED: "true",
    CHECKIN_WRITER_REGION: "standard",
    CHECKIN_WRITER_OPENAI_STANDARD_KEY: "fake-key",
  }))
    vi.stubEnv(k, v);
  const request = vi
    .fn()
    .mockResolvedValue(
      Response.json(
        { id: "gpt-4.1-mini", other: "hidden" },
        { status: Number(status) },
      ),
    );
  vi.stubGlobal("fetch", request);
  query.mockResolvedValue({ rows: [{}] });
  const res = { set: vi.fn(), json: vi.fn() };
  await checkinDiagnostic({} as Request, res as unknown as ExpressResponse);
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith(
    "https://api.openai.com/v1/models/gpt-4.1-mini",
    expect.objectContaining({ method: "GET", redirect: "error" }),
  );
  expect(request.mock.calls[0][1].body).toBeUndefined();
  expect(res.set).toHaveBeenCalledWith("Cache-Control", "private, no-store");
  expect(res.json).toHaveBeenCalledWith({
    consent: true,
    extraction: true,
    model,
    project: true,
    memory: true,
    writer: true,
  });
});
it("blocks disabled transport and keeps errors private", async () => {
  vi.stubEnv("CHECKIN_MEMORY_WRITER_ENABLED", "false");
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  verifyProject.mockRejectedValue(Error("hidden"));
  const res = { set: vi.fn(), json: vi.fn() };
  await checkinDiagnostic({} as Request, res as unknown as ExpressResponse);
  expect(request).not.toHaveBeenCalled();
  expect(query).not.toHaveBeenCalled();
  expect(res.json.mock.calls[0][0]).toMatchObject({
    model: "unconfigured",
    project: false,
    writer: false,
  });
  expect(JSON.stringify(res.json.mock.calls)).not.toContain("hidden");
});
