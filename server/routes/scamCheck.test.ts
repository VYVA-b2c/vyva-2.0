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

import { scamCheckHandler } from "./scamCheck";

async function check() {
  const json = vi.fn();
  const res = { json, status: vi.fn(() => res) } as unknown as Response;
  await scamCheckHandler({ body: { image: "data:image/png;base64,AAAA", language: "es" } } as Request, res);
  return json.mock.calls[0][0];
}

function modelReturns(content: unknown) {
  createMock.mockResolvedValue({
    choices: [{ message: { content: typeof content === "string" ? content : JSON.stringify(content) } }],
  });
}

const assessment = { resultTitle: "Title", explanation: "Reason.", steps: ["One"] };

describe("scam check never reports a failed check as Safe", () => {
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
    expect(await check()).toMatchObject({ riskLevel: "Unknown", isFallback: true });
    expect(createMock).not.toHaveBeenCalled();
  });

  it("returns Unknown when the analysis request fails", async () => {
    createMock.mockRejectedValue(new Error("timeout"));
    expect(await check()).toMatchObject({ riskLevel: "Unknown", isFallback: true });
  });

  it.each([
    ["cut-off JSON", '{"riskLevel":"Sa'],
    ["empty content", ""],
    ["null", "null"],
    ["an empty object", {}],
    ["Safe without an explanation", { riskLevel: "Safe", steps: ["One"] }],
  ])("returns Unknown and saves nothing for %s", async (_name, content) => {
    modelReturns(content);
    expect(await check()).toMatchObject({ riskLevel: "Unknown", isFallback: true });
    expect(insertMock).not.toHaveBeenCalled();
  });

  it.each([[undefined], ["Legitimate"], [7]])("does not turn the unrecognised level %s into Safe", async (riskLevel) => {
    modelReturns({ ...assessment, riskLevel });
    expect((await check()).riskLevel).toBe("Unknown");
    expect(valuesMock).toHaveBeenCalledWith(expect.objectContaining({ risk_level: "Unknown" }));
  });

  it.each([
    ["Safe", "Safe"],
    ["Suspicious", "Suspicious"],
    ["SCAM", "Scam"],
    ["Unknown", "Unknown"],
  ])("keeps a real %s assessment", async (riskLevel, expected) => {
    modelReturns({ ...assessment, riskLevel });
    const result = await check();
    expect(result).toEqual({ ...assessment, riskLevel: expected });
    expect(valuesMock).toHaveBeenCalledWith(expect.objectContaining({ risk_level: expected }));
  });

  it("keeps a warning even when its explanation is missing", async () => {
    modelReturns({ riskLevel: "Scam", steps: ["Do not pay."] });
    expect((await check()).riskLevel).toBe("Scam");
  });

  it("tells the model not to call unreadable images Safe", async () => {
    modelReturns({ ...assessment, riskLevel: "Safe" });
    await check();
    const prompt = createMock.mock.calls[0][0].messages[0].content as string;
    expect(prompt).toContain("Never use Safe for something you could not read.");
    expect(prompt).not.toContain('set riskLevel to "Safe"');
  });
});
