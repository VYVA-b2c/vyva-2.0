import { createHmac, randomUUID } from "node:crypto";

type Env = Record<string, string | undefined>;

/** Off until every value is set. VYVA OS has its own switch as well. */
export function lifeBookConfig(env: Env = process.env) {
  const secret = env.CONSUMER_BRIDGE_JWT_SECRET ?? "";
  if (env.LIFE_BOOK_ENABLED !== "true" || !env.LIFE_BOOK_URL || !env.LIFE_BOOK_ACCOUNT_ID || secret.length < 32) return null;
  try {
    const url = new URL(env.LIFE_BOOK_URL);
    const local = url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname);
    return url.protocol === "https:" || local ? { origin: url.origin, account: env.LIFE_BOOK_ACCOUNT_ID, secret } : null;
  } catch {
    return null;
  }
}
type Config = NonNullable<ReturnType<typeof lifeBookConfig>>;

function token(config: Config, audience: string, subject: string) {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const claims = `${part({ alg: "HS256", typ: "JWT" })}.${part({
    iss: "vyva-consumer", aud: audience, sub: subject, account_id: config.account,
    iat: now, exp: now + 60, jti: randomUUID(),
  })}`;
  return `${claims}.${createHmac("sha256", config.secret).update(claims).digest("base64url")}`;
}

export type LifeBookPerson = { subject: string; name: string; language: string; timezone: string | null; phone: string | null };

/** The number captured in onboarding, or null when it is not a full international number. */
export function lifeBookPhone(value: string | null) {
  const phone = (value ?? "").replace(/[\s().-]/g, "").replace(/^00/, "+");
  return /^\+[1-9]\d{7,14}$/.test(phone) ? phone : null;
}

/** Tells VYVA OS that this person's Life Book is on or off. */
export async function switchLifeBook(config: Config, on: boolean, person: Partial<LifeBookPerson> & { subject: string }) {
  const reply = await fetch(`${config.origin}/api/v1/bridge/life-book`, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(8000),
    headers: {
      Authorization: `Bearer ${token(config, "vyva-os-bridge-v1", "vyva-consumer-bridge")}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ ...person, on }),
  });
  const body = reply.ok ? (await reply.json()) as { on?: unknown } : null;
  if (body?.on !== on) throw new Error("Life Book unavailable");
}

/** A single-use address, valid for one minute, that opens this person's book. */
export const lifeBookAddress = (config: Config, subject: string) =>
  `${config.origin}/my-stories/open#${token(config, "vyva-life-book-pass-v1", subject)}`;
