import { createHash, timingSafeEqual } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";

const SESSION_AUDIENCE = "advisor-tools";
const BRIDGE_AUDIENCE = "vyva-core-advisor";
export const ADVISOR_SESSION_MINUTES = 45;
const BRIDGE_MAX_SECONDS = 300;
const BRIDGE_PERMISSION = "personal_advisor:start";
const key = (secret: string) => new TextEncoder().encode(secret);

export function secretMatches(given: string | undefined, expected: string | null) {
  if (!given || !expected) return false;
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(given), digest(expected));
}

/** The token names the session only. Person, workspace and topics are read from the session row. */
export function signAdvisorSession(sessionId: string, secret: string) {
  return new SignJWT({ sid: sessionId }).setProtectedHeader({ alg: "HS256" }).setIssuedAt()
    .setAudience(SESSION_AUDIENCE).setExpirationTime(`${ADVISOR_SESSION_MINUTES}m`).sign(key(secret));
}

export async function verifyAdvisorSession(token: string | undefined, secret: string | null) {
  if (!token || !secret) return null;
  try {
    const { payload } = await jwtVerify(token, key(secret), { audience: SESSION_AUDIENCE, algorithms: ["HS256"], requiredClaims: ["exp"] });
    return typeof payload.sid === "string" ? payload.sid : null;
  } catch {
    return null;
  }
}

const id = (value: unknown) => (typeof value === "string" && /^[\w.:-]{1,200}$/.test(value) ? value : null);

export async function verifyAdvisorBridge(token: string | undefined, secret: string | null) {
  if (!token || !secret) return null;
  try {
    const { payload } = await jwtVerify(token, key(secret), { audience: BRIDGE_AUDIENCE, algorithms: ["HS256"], requiredClaims: ["exp", "iat"] });
    const now = Date.now() / 1000;
    if (payload.exp! - payload.iat! > BRIDGE_MAX_SECONDS || payload.iat! > now + 30) return null;
    const claims = {
      jti: id(payload.jti), organisationId: id(payload.organisation_id), workspaceId: id(payload.workspace_id),
      personId: id(payload.person_id), actorId: id(payload.actor_id),
    };
    if (!Array.isArray(payload.permissions) || !payload.permissions.includes(BRIDGE_PERMISSION)) return null;
    return Object.values(claims).every(Boolean) ? claims as { [K in keyof typeof claims]: string } : null;
  } catch {
    return null;
  }
}
