import type { Request, Response } from "express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { createMock, insertMock, valuesMock } = vi.hoisted(() => {
  const valuesMock = vi.fn(async () => undefined);
  return { createMock: vi.fn(), valuesMock, insertMock: vi.fn(() => ({ values: valuesMock })) };
});

vi.mock("openai", () => ({
  default: class {
    chat = { completions: { create: createMock } };
  },
}));
vi.mock("../db.js", () => ({ db: { insert: insertMock } }));

import { homeScanHandler } from "./homeScan";
import { woundScanHandler } from "./woundScan";

const SCANNERS = [
  {
    name: "home scan", handler: homeScanHandler, field: "riskLevel", column: "risk_level",
    reassuring: "Safe", warnings: ["Low Risk", "High Risk"],
    body: { resultTitle: "Title", hazards: [], advice: "Advice." },
  },
  {
    name: "wound scan", handler: woundScanHandler, field: "severity", column: "severity",
    reassuring: "Minor", warnings: ["Moderate", "Serious"],
    body: { resultTitle: "Title", imageType: "wound_photo", advice: "Advice." },
  },
];

function modelReturns(content: unknown) {
  createMock.mockResolvedValue({
    choices: [{ message: { content: typeof content === "string" ? content : JSON.stringify(content) } }],
  });
}

describe.each(SCANNERS)("$name never reports a failed check as $reassuring", (scanner) => {
  async function scan() {
    const json = vi.fn();
    const res = { json, status: vi.fn(() => res) } as unknown as Response;
    await scanner.handler({ body: { image: "data:image/png;base64,AAAA", language: "es" } } as Request, res);
    return json.mock.calls[0][0] as Record<string, unknown>;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("OPENAI_API_KEY", "test");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("returns Unknown when the analysis key is missing", async () => {
    vi.stubEnv("OPENAI_API_KEY", "");
    expect(await scan()).toMatchObject({ [scanner.field]: "Unknown", isFallback: true });
  });

  it("returns Unknown when the analysis request fails", async () => {
    createMock.mockRejectedValue(new Error("timeout"));
    expect(await scan()).toMatchObject({ [scanner.field]: "Unknown", isFallback: true });
  });

  it.each([
    ["cut-off JSON", () => `{"${scanner.field}":"`],
    ["empty content", () => ""],
    ["null", () => "null"],
    ["an empty object", () => ({})],
    ["a reassuring level with no advice", () => ({ ...scanner.body, advice: "", [scanner.field]: scanner.reassuring })],
  ])("returns Unknown and saves nothing for %s", async (_name, content) => {
    modelReturns(content());
    expect(await scan()).toMatchObject({ [scanner.field]: "Unknown", isFallback: true });
    expect(insertMock).not.toHaveBeenCalled();
  });

  it.each([[undefined], ["Fine"], [7]])("does not turn the unrecognised level %s into a reassuring one", async (level) => {
    modelReturns({ ...scanner.body, [scanner.field]: level });
    expect((await scan())[scanner.field]).toBe("Unknown");
    expect(valuesMock).toHaveBeenCalledWith(expect.objectContaining({ [scanner.column]: "Unknown" }));
  });

  it("keeps every real level, whatever its letter case", async () => {
    for (const level of [scanner.reassuring, ...scanner.warnings]) {
      modelReturns({ ...scanner.body, [scanner.field]: level.toUpperCase() });
      expect((await scan())[scanner.field]).toBe(level);
    }
  });

  it("keeps a warning even when its advice is missing", async () => {
    modelReturns({ [scanner.field]: scanner.warnings[1] });
    expect((await scan())[scanner.field]).toBe(scanner.warnings[1]);
  });
});

describe("images that cannot be made out", () => {
  beforeEach(() => vi.stubEnv("OPENAI_API_KEY", "test"));
  afterEach(() => vi.unstubAllEnvs());

  it.each([["Minor", "Unknown"], ["Serious", "Serious"]])("rates an unclear wound photo marked %s as %s", async (severity, expected) => {
    modelReturns({ severity, imageType: "unclear", advice: "Please retake the photo." });
    const json = vi.fn();
    await woundScanHandler({ body: { image: "data:image/png;base64,AAAA" } } as Request, { json } as unknown as Response);
    expect(json.mock.calls[0][0].severity).toBe(expected);
  });

  it("tells both models not to reassure", async () => {
    const prompts: string[] = [];
    for (const { handler } of SCANNERS) {
      createMock.mockClear();
      modelReturns({});
      await handler({ body: { image: "data:image/png;base64,AAAA" } } as Request, { json: vi.fn() } as unknown as Response);
      prompts.push(createMock.mock.calls[0][0].messages[0].content);
    }
    expect(prompts[0]).toContain("Never use Safe for something you could not see.");
    expect(prompts[1]).toContain('never "Minor"');
  });
});
