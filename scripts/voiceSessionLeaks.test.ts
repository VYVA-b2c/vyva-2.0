import { describe, expect, it } from "vitest";

import {
  ALLOWED_DETAIL_KEYS,
  ALLOWED_RAW_KEYS,
  isClean,
  unexpectedKeys,
  // @ts-expect-error -- .mjs module without types, same as bcContentDrift.mjs
} from "./voiceSessionLeaks.mjs";

// The shape voiceSessions.ts actually persists: server-derived outcomes only.
const legitimate = {
  voice_details: [
    { detail_key: "answer", status: "confirmed", points: 1, max_points: 1 },
    { detail_key: "answer", status: "confirmed", points: 0, max_points: 1 },
  ],
};

describe("voiceSessionLeaks", () => {
  it("passes the shape the voice path really stores", () => {
    expect(unexpectedKeys(legitimate)).toEqual([]);
    expect(isClean(legitimate)).toBe(true);
  });

  it("passes an empty or null raw_response", () => {
    expect(unexpectedKeys(null)).toEqual([]);
    expect(unexpectedKeys({})).toEqual([]);
    expect(unexpectedKeys({ voice_details: [] })).toEqual([]);
  });

  // The whole point of the check. Each of these is a leak the member's own
  // words would travel in, and a blacklist of the word "transcript" would miss
  // every one but the first.
  it.each([
    ["transcript", { voice_details: [], transcript: "sieben" }],
    ["answer at the top level", { voice_details: [], answer: 7 }],
    ["audio url", { voice_details: [], audio_url: "https://example/x.wav" }],
    ["a field named heard", { voice_details: [], heard: "siete" }],
    ["a field named said", { voice_details: [], said: "melon" }],
    ["a field named utterance", { voice_details: [], utterance: "drei" }],
    ["a plausible-looking spoken_text", { voice_details: [], spoken_text: "tres" }],
  ])("catches %s", (_label, payload) => {
    const found = unexpectedKeys(payload);
    expect(found.length).toBeGreaterThan(0);
    expect(isClean(payload)).toBe(false);
  });

  it("catches a leak hidden inside a detail entry", () => {
    // The container is permitted; the field inside it is not. A top-level-only
    // check would pass this, which is the bug this test exists for.
    const payload = {
      voice_details: [
        {
          detail_key: "answer",
          status: "confirmed",
          points: 1,
          max_points: 1,
          raw_answer: "sieben",
        },
      ],
    };
    expect(unexpectedKeys(payload)).toContain("voice_details[0].raw_answer");
  });

  it("catches a leak nested two levels down", () => {
    const payload = {
      voice_details: [
        {
          detail_key: "answer",
          status: "confirmed",
          points: 1,
          max_points: 1,
          meta: { transcript: "melón" },
        },
      ],
    };
    const found = unexpectedKeys(payload);
    expect(found).toContain("voice_details[0].meta");
    expect(found.some((p: string) => p.endsWith("transcript"))).toBe(true);
  });

  it("reports the path, not just a boolean", () => {
    // A failure has to say where, or the operator cannot act on it.
    expect(unexpectedKeys({ voice_details: [], transcript: "x" })).toEqual(["transcript"]);
  });

  it("does not quietly widen its allowed sets", () => {
    // If someone adds a key here, the leak check stops covering it. Pinning the
    // sets means that shows up as a failing test rather than as silence.
    expect([...ALLOWED_RAW_KEYS].sort()).toEqual(["voice_details"]);
    expect([...ALLOWED_DETAIL_KEYS].sort()).toEqual([
      "detail_key",
      "max_points",
      "points",
      "status",
    ]);
  });
});
