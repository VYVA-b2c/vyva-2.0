import { describe, expect, it } from "vitest";
import { parseRawAudioBody } from "./rawAudioBody.js";

describe("parseRawAudioBody", () => {
  it.each([undefined, null, "audio", [1, 2, 3], new Uint8Array(64)])(
    "rejects non-Buffer request bodies: %p",
    (value) => {
      expect(parseRawAudioBody(value)).toEqual({ ok: false, reason: "missing" });
    },
  );

  it("rejects undersized audio", () => {
    expect(parseRawAudioBody(Buffer.alloc(31))).toEqual({ ok: false, reason: "missing" });
  });

  it("returns a detached Buffer and its byte length", () => {
    const source = Buffer.alloc(64, 1);
    const result = parseRawAudioBody(source);

    expect(result).toMatchObject({ ok: true, byteLength: 64 });
    if (!result.ok) throw new Error("expected valid audio");
    expect(result.audio).not.toBe(source);
    source[0] = 9;
    expect(result.audio[0]).toBe(1);
  });

  it("enforces an explicit maximum", () => {
    expect(parseRawAudioBody(Buffer.alloc(65), { maxBytes: 64 })).toEqual({
      ok: false,
      reason: "too_large",
    });
  });
});
