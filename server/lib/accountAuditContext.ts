import type {} from "../types/express.js";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { Request, RequestHandler } from "express";

type Actor = { actor_id: string; auth_method: string };
type Context = { requestId: string; request?: Request; actor?: Actor; job?: string };
const contexts = new AsyncLocalStorage<Context>();

// Request IDs and actors never come from request bodies or forwarded headers.
export const accountAuditRequestContext: RequestHandler = (req, res, next) => {
  const context = { requestId: randomUUID(), request: req };
  res.setHeader("X-Vyva-Audit-Request-Id", context.requestId);
  contexts.run(context, next);
};

// Call only after a password, one-time token or other credential was verified.
export function setVerifiedAccountAuditActor(id: string, method: string): void {
  const context = contexts.getStore();
  if (context) context.actor = { actor_id: id, auth_method: method };
}

export function withAccountAuditJob<T>(name: string, operation: () => T): T {
  return contexts.run({ requestId: randomUUID(), job: name }, operation);
}

export function getAccountAuditContext() {
  const context = contexts.getStore();
  if (!context) return {};
  const req = context.request;
  const user = req?.user;
  const actor = context.actor ?? (user?.id ? {
    actor_id: user.id,
    auth_method: user.authProvider ?? "development_identity",
  } : null);
  // Use the Express route TEMPLATE, never originalUrl/path/query: tokens and
  // account identifiers can occur in real URLs.
  const route = typeof req?.route?.path === "string"
    ? `${req.baseUrl}${req.route.path}` : null;
  return {
    request_id: context.requestId,
    source: req ? "app_request" : "app_job",
    actor_kind: actor ? "authenticated_account" : context.job ? "system_job" : "unauthenticated_request",
    actor_id: actor?.actor_id ?? null,
    auth_method: actor?.auth_method ?? null,
    route,
    http_method: req?.method ?? null,
    job: context.job ?? null,
  };
}
