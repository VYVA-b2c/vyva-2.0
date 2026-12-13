import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { sql } from "drizzle-orm";
import { db } from "../db.js";
import { authMiddleware, requireUser, requireAdminUser } from "../middleware/auth.js";

export const accountAuditRouter = Router();
accountAuditRouter.use(rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: "draft-7", legacyHeaders: false }));
accountAuditRouter.use(authMiddleware, requireUser, requireAdminUser);
accountAuditRouter.get("/", async (req, res) => {
  const accountId = req.query.accountId;
  const before = req.query.before;
  const limit = req.query.limit === undefined ? 50 : Number(req.query.limit);
  if (typeof accountId !== "string" || !accountId.trim() || accountId.length > 200
    || (before !== undefined && (typeof before !== "string" || !/^[1-9][0-9]{0,18}$/.test(before)))
    || (typeof before === "string" && /^[1-9][0-9]{0,18}$/.test(before) && BigInt(before) > 9223372036854775807n)
    || !Number.isInteger(limit) || limit < 1 || limit > 100) {
    return res.status(400).json({ error: "Provide accountId, limit 1–100 and an optional audit ID cursor." });
  }
  try {
    const rows = await db.execute(sql`
      select id::text, account_id, operation, occurred_at, changed_fields,
             before_values, after_values, actor_kind, actor_id, auth_method,
             request_id, source, route, http_method, job, database_user,
             application_name, transaction_id::text
      from private_account_audit.account_changes
      where (account_id = ${accountId} or before_values->>'id' = ${accountId})
        and (${typeof before === "string" ? before : null}::bigint is null or id < ${typeof before === "string" ? before : null}::bigint)
      order by id desc limit ${limit + 1}`);
    const items = rows.rows.slice(0, limit);
    res.setHeader("Cache-Control", "no-store");
    return res.json({ items, nextBefore: rows.rows.length > limit ? items.at(-1)?.id : null,
      qualification: "Actor identifies an authenticated account or declared job, not proof of the human at the device. Database-session entries have no attributed human. Credential values are redacted. History begins at audit deployment; failed/rolled-back changes are not committed changes." });
  } catch (error) {
    console.error("[account-audit] read failed", error instanceof Error ? error.name : "unknown");
    return res.status(503).json({ error: "Account audit history is unavailable." });
  }
});
