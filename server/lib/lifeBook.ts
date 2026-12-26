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

async function tell(config: Config, body: object, wait: number) {
  const reply = await fetch(`${config.origin}/api/v1/bridge/life-book`, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(wait),
    headers: {
      Authorization: `Bearer ${token(config, "vyva-os-bridge-v1", "vyva-consumer-bridge")}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  return reply.ok ? (await reply.json()) as { on?: unknown; erased?: unknown } : null;
}

/** Tells VYVA OS that this person's Life Book is on or off. */
export async function switchLifeBook(config: Config, on: boolean, person: Partial<LifeBookPerson> & { subject: string }) {
  if ((await tell(config, { ...person, on }, 8000))?.on !== on) throw new Error("Life Book unavailable");
}

type Query = (sql: string, values: unknown[]) => Promise<{ rows: { profile_id: string }[] }>;
/**
 * A VYVA account is being closed. The person's own Life Book is deleted for good.
 * A book on another person's profile is only switched off, because its stories
 * belong to them. Throws unless VYVA OS confirms, so the account stays open and
 * the closure can be tried again. Repeating it is safe.
 */
export async function closeLifeBooks(query: Query, closing: string[], own: string[]) {
  const { rows: [table] } = await query("select 1 as profile_id where to_regclass('public.profile_modules') is not null", []);
  if (!table || !closing.length) return 0;
  const { rows } = await query(
    "select profile_id from profile_modules where profile_id = any($1::text[]) and module_key = 'life_stories' and opened_at is not null",
    [closing],
  );
  if (!rows.length) return 0;
  const config = lifeBookConfig();
  if (!config) throw new Error("Life Book is not configured");
  let deleted = 0;
  for (const { profile_id: subject } of rows) {
    if (!own.includes(subject)) {
      await switchLifeBook(config, false, { subject });
      continue;
    }
    if ((await tell(config, { subject, erase: true }, 60_000))?.erased !== true) throw new Error("Life Book not deleted");
    await query("delete from profile_modules where profile_id = $1 and module_key = 'life_stories'", [subject]);
    deleted++;
  }
  return deleted;
}

/** A single-use address, valid for one minute, that opens this person's book. */
export const lifeBookAddress = (config: Config, subject: string) =>
  `${config.origin}/my-stories/open#${token(config, "vyva-life-book-pass-v1", subject)}`;
