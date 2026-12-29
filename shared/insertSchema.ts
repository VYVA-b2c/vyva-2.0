import type { Table } from "drizzle-orm";
import { createInsertSchema as drizzleCreateInsertSchema, type HandleColumn } from "drizzle-zod";
import type { z } from "zod";

// drizzle-zod's generated-column predicate treats undefined as "always" when
// strictNullChecks is disabled, so it infers an empty insert shape. Drizzle's
// insert model already identifies writable keys under the same compiler options.
// Use its keys with drizzle-zod's column-schema types while retaining the
// original generator and its runtime validation.
type InsertShape<TTable extends Table> = {
  [Key in keyof TTable["_"]["columns"] as Key extends keyof TTable["$inferInsert"]
    ? Key
    : never]: HandleColumn<"insert", TTable["_"]["columns"][Key], Record<never, never>>;
};

export const createInsertSchema = drizzleCreateInsertSchema as unknown as <
  TTable extends Table,
>(table: TTable) => z.ZodObject<InsertShape<TTable>>;
