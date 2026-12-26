import { createHmac } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";

export const LEGACY_CONCIERGE_AGENT_ID = "agent_0801kq7qkh2dfn1vtn78by9ykpde";
const audience = "vyva-legacy-concierge-tools";
const issuer = "vyva-b2c";

function signingKey() {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("Missing JWT_SECRET for concierge tool authorization");

  // Keep the tool capability cryptographically separate from login sessions.
  return createHmac("sha256", secret).update(audience).digest();
}

export async function signLegacyConciergeToolToken(userId: string): Promise<string> {
  return new SignJWT({ scope: audience })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(issuer)
    .setAudience(audience)
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime("15m")
    .sign(signingKey());
}

export async function verifyLegacyConciergeToolToken(token: string): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(token, signingKey(), {
      algorithms: ["HS256"],
      audience,
      issuer,
      requiredClaims: ["sub", "exp", "iat"],
    });
    return payload.scope === audience && typeof payload.sub === "string" ? payload.sub : null;
  } catch {
    return null;
  }
}
