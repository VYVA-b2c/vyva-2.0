import type { Request } from "express";
import { ipKeyGenerator } from "express-rate-limit";

// These limits are applied after authentication. Use the verified account ID,
// never a client-provided profile ID or forwarding header. The IP fallback
// retains a bounded bucket if an upstream middleware has not attached a user.
export function accountRouteRateLimitOptions(limit: number) {
  return {
    windowMs: 60_000,
    limit,
    standardHeaders: "draft-8" as const,
    legacyHeaders: false,
    keyGenerator: (req: Request) => {
      const account = (req as Request & { user?: { id?: string | number } }).user?.id;
      return account === undefined || account === null || account === ""
        ? `ip:${ipKeyGenerator(req.ip ?? "unknown")}`
        : `account:${account}`;
    },
    message: { error: "Too many requests. Try again shortly." },
  };
}
