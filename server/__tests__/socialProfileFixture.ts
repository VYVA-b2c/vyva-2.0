import type { RequestHandler } from "express";
import { inArray } from "drizzle-orm";
import { db } from "../db.js";
import { profiles } from "../../shared/schema.js";

/** Seed persisted profiles for the synthetic identities used by social API tests. */
export function createSocialProfileFixture() {
  const createdIds = new Set<string>();
  async function seed(id: string, values: Partial<typeof profiles.$inferInsert> = {}) {
    const [created] = await db.insert(profiles)
      .values({ language: "en", country_code: null, ...values, id })
      .onConflictDoNothing()
      .returning({ id: profiles.id });
    if (created) createdIds.add(created.id);
  }
  const middleware: RequestHandler = async (req, _res, next) => {
    try {
      const testUserId = req.header("x-user-id");
      if (testUserId && !createdIds.has(testUserId)) {
        await seed(testUserId);
      }
      next();
    } catch (error) {
      next(error);
    }
  };
  return {
    middleware,
    seed,
    async cleanup() {
      if (createdIds.size) await db.delete(profiles).where(inArray(profiles.id, [...createdIds]));
      createdIds.clear();
    },
  };
}
