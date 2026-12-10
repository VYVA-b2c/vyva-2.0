export type RawAudioBodyResult =
  | { ok: true; audio: Buffer; byteLength: number }
  | { ok: false; reason: "missing" | "too_large" };

type RawAudioBodyOptions = {
  minBytes?: number;
  maxBytes?: number;
};

export function parseRawAudioBody(
  value: unknown,
  { minBytes = 32, maxBytes }: RawAudioBodyOptions = {},
): RawAudioBodyResult {
  if (!Buffer.isBuffer(value)) {
    return { ok: false, reason: "missing" };
  }

  const audio = Buffer.from(value);
  const byteLength = Buffer.byteLength(audio);

  if (byteLength < minBytes) {
    return { ok: false, reason: "missing" };
  }
  if (maxBytes !== undefined && byteLength > maxBytes) {
    return { ok: false, reason: "too_large" };
  }

  return { ok: true, audio, byteLength };
}
