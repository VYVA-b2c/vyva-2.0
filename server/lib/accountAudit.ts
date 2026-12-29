import { sql } from "drizzle-orm";
import type { db } from "../db.js";
import { getAccountAuditContext } from "./accountAuditContext.js";

type AuditTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Account mutation + audit trigger commit together; failures roll both back.
 * Transaction-local context is restored even inside an existing transaction.
 * No network requests or full HTTP lifecycle are held inside this transaction.
 */
export async function withAccountAudit<T>(
  database: Pick<typeof db, "transaction">,
  operation: (transaction: AuditTransaction) => Promise<T>,
): Promise<T> {
  return database.transaction(async (tx) => {
    const previous = await tx.execute<{ context: string | null }>(
      sql`select current_setting('vyva.account_audit_context', true) as context`,
    );
    await tx.execute(sql`select set_config('vyva.account_audit_context', ${JSON.stringify(getAccountAuditContext())}, true)`);
    const result = await operation(tx);
    await tx.execute(sql`select set_config('vyva.account_audit_context', ${previous.rows[0]?.context ?? ""}, true)`);
    return result;
  });
}
