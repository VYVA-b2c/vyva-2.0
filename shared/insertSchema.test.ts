import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { describe, expect, expectTypeOf, it } from "vitest";
import { createInsertSchema } from "./insertSchema.js";

const records = pgTable("insert_schema_fixture", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  name: text("name").notNull(),
  score: integer("score").notNull().default(0),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

describe("createInsertSchema", () => {
  it("exposes writable columns and preserves validation after omitting managed fields", () => {
    const schema = createInsertSchema(records).omit({ createdAt: true });

    expectTypeOf<keyof typeof schema.shape>().toEqualTypeOf<"name" | "score">();
    expect(Object.keys(schema.shape)).toEqual(["name", "score"]);
    expect(schema.parse({ name: "Example", id: 1, createdAt: new Date() })).toEqual({ name: "Example" });
    expect(schema.safeParse({ name: "Example", score: 2 }).success).toBe(true);
    expect(schema.safeParse({ name: "Example", score: "2" }).success).toBe(false);
    expect(schema.safeParse({ score: 2 }).success).toBe(false);
  });
});
