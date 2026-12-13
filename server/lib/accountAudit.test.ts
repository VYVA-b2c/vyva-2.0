import express from "express";
import request from "supertest";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { withAccountAudit } from "./accountAudit.js";
import { accountAuditRequestContext, getAccountAuditContext, setVerifiedAccountAuditActor, withAccountAuditJob } from "./accountAuditContext.js";

describe("account-change attribution", () => {
  it("routes every application ORM account mutation through the audit transaction", () => {
    const uncovered: string[] = [];
    function scan(dir: string) {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) { scan(file); continue; }
        if (!file.endsWith(".ts") || file.endsWith(".test.ts")) continue;
        const ast = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
        function visit(node: ts.Node) {
          if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
            && ["update", "insert", "delete"].includes(node.expression.name.text)
            && node.arguments[0]?.getText(ast) === "users") {
            let parent = node.parent; let wrapped = false;
            while (parent) {
              if (ts.isCallExpression(parent) && parent.expression.getText(ast) === "withAccountAudit") { wrapped = true; break; }
              parent = parent.parent;
            }
            if (!wrapped) uncovered.push(`${file}:${ast.getLineAndCharacterOfPosition(node.getStart(ast)).line + 1}`);
          }
          ts.forEachChild(node, visit);
        }
        visit(ast);
      }
    }
    scan("server"); expect(uncovered).toEqual([]);
  });
  it("uses server request IDs, verified accounts and token-free route templates", async () => {
    const app = express(); app.use(express.json(), accountAuditRequestContext);
    app.post("/fixture/:token", (req, res) => {
      req.user = { id: "actual-session", authProvider: "legacy" };
      res.json(getAccountAuditContext());
    });
    const r = await request(app).post("/fixture/secret-url-token?password=hidden")
      .set("x-request-id", "forged").set("x-user-id", "forged")
      .send({ actor_id: "forged", request_id: "forged", route: "/forged" }).expect(200);
    expect(r.body).toMatchObject({ actor_id: "actual-session", actor_kind: "authenticated_account", auth_method: "legacy", route: "/fixture/:token", http_method: "POST", source: "app_request" });
    expect(r.body.request_id).toBe(r.headers["x-vyva-audit-request-id"]);
    expect(r.body.request_id).not.toBe("forged");
    expect(JSON.stringify(r.body)).not.toMatch(/secret-url-token|password|hidden/);
  });

  it("isolates concurrent requests and records verified sign-in credentials without a pre-existing session", async () => {
    const app = express(); app.use(accountAuditRequestContext);
    app.get("/sign-in/:fixture", async (req, res) => {
      setVerifiedAccountAuditActor(req.params.fixture, "fixture_verified_credential");
      await new Promise(resolve => setTimeout(resolve, req.params.fixture === "first" ? 20 : 1));
      res.json(getAccountAuditContext());
    });
    const [a, b] = await Promise.all([request(app).get("/sign-in/first"), request(app).get("/sign-in/second")]);
    expect(a.body.actor_id).toBe("first"); expect(b.body.actor_id).toBe("second");
    expect(a.body.request_id).not.toBe(b.body.request_id);
    expect(getAccountAuditContext()).toEqual({});
  });

  it("does not invent an authenticated actor for anonymous requests or background writes", async () => {
    const app = express(); app.use(accountAuditRequestContext);
    app.post("/reset-request", (_req, res) => res.json(getAccountAuditContext()));
    const r = await request(app).post("/reset-request");
    expect(r.body).toMatchObject({ actor_kind: "unauthenticated_request", actor_id: null });
    expect(withAccountAuditJob("known-maintenance", getAccountAuditContext)).toMatchObject({ actor_kind: "system_job", job: "known-maintenance", actor_id: null });
    expect(getAccountAuditContext()).toEqual({});
  });

  it("sets context on the mutation transaction and restores prior nested context", async () => {
    const execute = vi.fn().mockResolvedValue({ rows: [{ context: "previous-context" }] });
    const tx = { execute };
    const database = { transaction: vi.fn(async (fn: (value: unknown) => Promise<unknown>) => fn(tx)) };
    const operation = vi.fn(async (received) => { expect(received).toBe(tx); return "saved"; });
    expect(await withAccountAudit(database as never, operation)).toBe("saved");
    const dialect = new PgDialect();
    const queries = execute.mock.calls.map(([q]) => dialect.sqlToQuery(q));
    expect(queries[1].sql).toContain("set_config");
    expect(queries[1].params).toEqual(["{}"]);
    expect(queries[2].params).toEqual(["previous-context"]);
    expect(operation).toHaveBeenCalledOnce();
  });

  it("propagates audit/operation errors for transaction rollback, without unaudited retry", async () => {
    const fail = new Error("audit storage rejected write");
    const database = { transaction: vi.fn(async () => { throw fail; }) };
    const operation = vi.fn();
    await expect(withAccountAudit(database as never, operation)).rejects.toBe(fail);
    expect(operation).not.toHaveBeenCalled();
    expect(database.transaction).toHaveBeenCalledOnce();
  });
});
