import { hkdfSync } from "node:crypto";
const dayMs = 86400000;
const leaseMs = 300000;
type Retired = { version: string; root: string; retiredAt: number };
const validVersion = (v: unknown) => typeof v === "string" && /^[a-z0-9_-]{1,32}$/i.test(v);
const validRoot = (s: unknown) => typeof s === "string" && /^[a-f0-9]{64}$/i.test(s);

// Synthetic review contract. Root material must stay in the backend secret manager.
// Keep retired versions available through the last possible write lease + 24h.
export function sequenceKeys(owner: string, now = Date.now()) {
  const root = process.env.SEQUENCE_RESERVE_ROOT;
  const version = process.env.SEQUENCE_RESERVE_VERSION ?? "v1";
  if (
    process.env.SEQUENCE_RESERVE !== "true" ||
    !owner ||
    !root ||
    !validRoot(root) ||
    !validVersion(version)
  )
    throw Error("Reserve unavailable");
  let retired: Retired[];
  try {
    retired = JSON.parse(process.env.SEQUENCE_RESERVE_RETIRED ?? "[]");
  } catch {
    throw Error("Reserve unavailable");
  }
  const versions = new Set([version]),
    roots = new Set([root.toLowerCase()]);
  if (!Array.isArray(retired) || retired.length > 4) throw Error("Reserve unavailable");
  for (const r of retired) {
    if (
      !r ||
      !validVersion(r.version) ||
      !validRoot(r.root) ||
      !Number.isSafeInteger(r.retiredAt) ||
      r.retiredAt > now ||
      r.retiredAt < 0 ||
      versions.has(r.version) ||
      roots.has(r.root.toLowerCase())
    )
      throw Error("Reserve unavailable");
    versions.add(r.version);
    roots.add(r.root.toLowerCase());
  }
  const day = Math.floor(now / dayMs);
  const derive = (secret: string) =>
    [day, day - 1].map((epoch) =>
      Buffer.from(
        hkdfSync(
          "sha256",
          Buffer.from(secret, "hex"),
          "vyva.sequence.reserve.v2",
          JSON.stringify([owner, epoch]),
          32,
        ),
      ).toString("base64"),
    );
  return {
    owner,
    day,
    version,
    issuedAt: now,
    writeUntil: Math.min((day + 1) * dayMs, now + leaseMs),
    keys: derive(root),
    readers: retired
      .filter((r) => r.retiredAt + leaseMs + dayMs > now)
      .map((r) => ({ version: r.version, keys: derive(r.root) })),
  };
}

// Only marked recovery submissions use this extra guard. Existing clients have no envelope.
export function reserveExpired(until: unknown, now = Date.now()) {
  return (
    until !== undefined &&
    (typeof until !== "number" || !Number.isSafeInteger(until) || until <= now || until > now + dayMs)
  );
}
