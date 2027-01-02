import { isIP } from "node:net";
import type { Request } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";

// Vercel supplies the original address separately from generic proxy chains.
// https://vercel.com/docs/headers/request-headers#x-vercel-forwarded-for
// Never infer a trusted proxy from a request header or change app-wide trust.
export function activityClientKey(req: Request): string {
  const edge = process.env.VERCEL === "1" && req.headers["x-vercel-forwarded-for"];
  const address = typeof edge === "string" && !edge.includes("%") && isIP(edge)
    ? edge
    : req.socket.remoteAddress;
  return address && isIP(address) ? ipKeyGenerator(address) : "unknown";
}

export function activityRateLimit(limit: number) {
  return rateLimit({ windowMs: 60_000, limit, keyGenerator: activityClientKey });
}
