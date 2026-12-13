import fs from "node:fs";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import { withAccountAudit } from "../server/lib/accountAudit.js";
import { withAccountAuditJob } from "../server/lib/accountAuditContext.js";
import { describe, expect, it } from "vitest";
const migration = fs.readFileSync(new URL("./20261213111851_account_change_audit.sql", import.meta.url), "utf8");
const url = process.env.TASK10_POSTGRES_URL;
describe("account-change audit PostgreSQL behavior", () => {
  it("has no data backfill and uses a private, locked-down audit schema", () => {
    expect(migration).not.toMatch(/update\s+public\.users|delete\s+from\s+public\.users/i);
    expect(migration).toContain("enable row level security");
    expect(migration).toContain("security definer set search_path = ''");
  });
  it.runIf(url)("captures exact redacted differences atomically, denies tampering and preserves existing users", async () => {
    if (!url || !/task10.*(test|tmp|ci|scratch)/i.test(new URL(url).pathname)) throw new Error("Disposable Task10 PostgreSQL database required");
    const c = new pg.Client({ connectionString: url }); await c.connect();
    try {
      await c.query("begin");
      await c.query("create table if not exists public.users (id text primary key, email text, password_hash text, reset_token text, last_seen_at timestamptz, active_profile_id text)");
      await c.query("insert into public.users (id,email) values ('audit-legacy','retained@example.invalid')");
      const original = (await c.query("select to_jsonb(u) row from public.users u where id='audit-legacy'")).rows[0].row;
      await c.query(migration); await c.query(migration);
      expect((await c.query("select to_jsonb(u) row from public.users u where id='audit-legacy'")).rows[0].row).toEqual(original);
      expect((await c.query("select count(*)::int n from private_account_audit.account_changes")).rows[0].n).toBe(0);
      await c.query("insert into public.users(id,email,password_hash,reset_token) values ('audit-fresh','old@example.invalid','not-a-real-password','fixture-secret')");
      let a = (await c.query("select * from private_account_audit.account_changes order by id desc limit 1")).rows[0];
      expect(a).toMatchObject({ operation: "INSERT", actor_kind: "database_session_unattributed", before_values: {} });
      expect(a.after_values.password_hash).toBe("[REDACTED]"); expect(a.after_values.reset_token).toBe("[REDACTED]");
      const ctx = { actor_kind: "authenticated_account", actor_id: "verified-operator", request_id: "server-request", source: "app_request", auth_method: "legacy", route: "/api/profile", http_method: "PATCH" };
      await c.query("select set_config('vyva.account_audit_context',$1,true)",[JSON.stringify(ctx)]);
      await c.query("update public.users set email='new@example.invalid',password_hash='different-secret',last_seen_at='2026-12-13T12:00:00Z' where id='audit-fresh'");
      a = (await c.query("select * from private_account_audit.account_changes order by id desc limit 1")).rows[0];
      expect(a.changed_fields).toEqual(["email","last_seen_at","password_hash"]);
      expect(a.before_values).toEqual({ email: "old@example.invalid", last_seen_at: null, password_hash: "[REDACTED]" });
      expect(a.after_values).toEqual({ email: "new@example.invalid", last_seen_at: "2026-12-13T12:00:00+00:00", password_hash: "[REDACTED]" });
      expect(a).toMatchObject(ctx);
      const count = async () => (await c.query("select count(*)::int n from private_account_audit.account_changes")).rows[0].n;
      const n = await count();
      await c.query("update public.users set email=email where id='audit-fresh'"); expect(await count()).toBe(n);
      await c.query("savepoint rollback_case");
      await c.query("update public.users set email='rolled-back@example.invalid' where id='audit-fresh'");
      expect(await count()).toBe(n + 1); await c.query("rollback to savepoint rollback_case"); expect(await count()).toBe(n);
      for (const query of ["update private_account_audit.account_changes set actor_id='forged'", "delete from private_account_audit.account_changes", "truncate private_account_audit.account_changes"]) {
        await c.query("savepoint immutable_case"); await expect(c.query(query)).rejects.toThrow("append-only"); await c.query("rollback to savepoint immutable_case");
      }
      await c.query("savepoint fail_closed");
      await c.query("alter table private_account_audit.account_changes add constraint fail_new_audit check (false) not valid");
      await expect(c.query("update public.users set email='must-not-save@example.invalid' where id='audit-fresh'")).rejects.toThrow();
      await c.query("rollback to savepoint fail_closed");
      expect((await c.query("select email from public.users where id='audit-fresh'")).rows[0].email).toBe("new@example.invalid");
      await c.query("create role account_audit_test_reader nologin");
      await c.query("savepoint restricted_case"); await c.query("set local role account_audit_test_reader");
      await expect(c.query("select * from private_account_audit.account_changes")).rejects.toThrow("permission denied"); await c.query("rollback to savepoint restricted_case");
      await c.query("select set_config('vyva.account_audit_context','',true)");
      await c.query("delete from public.users where id='audit-fresh'");
      a = (await c.query("select * from private_account_audit.account_changes order by id desc limit 1")).rows[0];
      expect(a).toMatchObject({ operation: "DELETE", actor_kind: "database_session_unattributed", actor_id: null, after_values: {} });
      expect(a.before_values.email).toBe("new@example.invalid");
      expect(JSON.stringify((await c.query("select * from private_account_audit.account_changes")).rows)).not.toMatch(/fixture-secret|different-secret|not-a-real-password/);
    } finally { await c.query("rollback"); await c.end(); }
  });
  it.runIf(url)("uses real nested transactions without leaking request/job context on pooled connections", async () => {
    if (!url || !/task10.*(test|tmp|ci|scratch)/i.test(new URL(url).pathname)) throw new Error("Disposable Task10 PostgreSQL database required");
    const c = new pg.Client({ connectionString: url }); await c.connect();
    const rollback = new Error("rollback disposable proof");
    try {
      await expect(drizzle(c).transaction(async (outer) => {
        await outer.execute(sql.raw("create table if not exists public.users (id text primary key, email text, password_hash text, reset_token text, last_seen_at timestamptz, active_profile_id text)"));
        await outer.execute(sql.raw(migration));
        await outer.execute(sql`insert into public.users(id,email) values ('audit-nested','first@example.invalid')`);
        await withAccountAuditJob("synthetic-maintenance", () => withAccountAudit(outer as never, async (tx) => {
          await tx.execute(sql`update public.users set email='second@example.invalid' where id='audit-nested'`);
        }));
        const job = await c.query("select actor_kind,job,source,request_id from private_account_audit.account_changes where account_id='audit-nested' order by id desc limit 1");
        expect(job.rows[0]).toMatchObject({ actor_kind: "system_job", job: "synthetic-maintenance", source: "app_job" });
        expect(job.rows[0].request_id).toBeTruthy();
        expect((await c.query("select nullif(current_setting('vyva.account_audit_context',true),'') as context")).rows[0].context).toBeNull();
        await outer.execute(sql`update public.users set email='third@example.invalid' where id='audit-nested'`);
        expect((await c.query("select actor_kind,actor_id,request_id from private_account_audit.account_changes where account_id='audit-nested' order by id desc limit 1")).rows[0])
          .toEqual({ actor_kind: "database_session_unattributed", actor_id: null, request_id: null });
        throw rollback;
      })).rejects.toBe(rollback);
    } finally { await c.end(); }
  });
});
