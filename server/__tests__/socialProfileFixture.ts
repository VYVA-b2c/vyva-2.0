import type { RequestHandler } from "express";
import { inArray } from "drizzle-orm";
import { db } from "../db.js";
import { profiles } from "../../shared/schema.js";

/** Give authenticated social test requests persisted profiles for their foreign keys. */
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
      if (req.user?.id && !createdIds.has(req.user.id)) {
        await seed(req.user.id);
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
