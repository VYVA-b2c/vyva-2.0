import { Router, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { pool } from "../db.js";
import { getActiveProfileContext } from "../lib/profileAccess.js";
import { lifeBookAddress, lifeBookConfig, lifeBookPhone, switchLifeBook, withLifeBookLock } from "../lib/lifeBook.js";
import { requireUser } from "../middleware/auth.js";
import { LIFE_BOOK, MODULES, type ModuleKey } from "../../shared/modules.js";

export const modulesRouter = Router();
modulesRouter.use(requireUser);
modulesRouter.use(rateLimit({
  windowMs: 60_000,
  limit: 60,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: (req) => req.user!.id,
  message: { error: "Too many requests. Try again shortly." },
}));

// A private rollout is restricted to the signed-in owner's direct profile.
// A configured restriction takes precedence over the public switch.
const testOwner = () => process.env.MODULE_CHOICE_TEST_OWNER?.trim();
const enabled = (req: Request) => process.env.MODULE_CHOICE_TEST_OWNER !== undefined
  ? Boolean(testOwner()) && req.user?.id === testOwner()
  : process.env.MODULE_CHOICE_ENABLED === "true";
const keys = MODULES.map((module) => module.key) as [ModuleKey, ...ModuleKey[]];
const choiceSchema = z.object({ on: z.array(z.enum(keys)).max(keys.length) }).strict();

type Saved = { module_key: string; selected: boolean; opened_at: Date | null };
const saved = async (profileId: string, db: Pick<typeof pool, "query"> = pool) =>
  (await db.query<Saved>("select module_key, selected, opened_at from profile_modules where profile_id = $1", [profileId])).rows;

/** Only the person and their main carer choose modules. */
async function chooser(req: Request, res: Response) {
  res.set("Cache-Control", "private, no-store");
  if (!req.user?.authProvider) return void res.sendStatus(401);
  const context = await getActiveProfileContext(req.user.id);
  if (testOwner() && (context.profileId !== testOwner() || context.role !== "elder")) {
    return void res.sendStatus(403);
  }
  if (!context.profileId) return void res.status(409).json({ error: "No care profile selected" });
  if (context.role && !["elder", "caregiver"].includes(context.role)) return void res.sendStatus(403);
  return { profileId: context.profileId, role: context.role };
}

function present(rows: Saved[]) {
  return MODULES.map(({ key, path }) => ({
    key,
    on: rows.some((row) => row.module_key === key && row.selected),
    path: key === LIFE_BOOK && !lifeBookConfig() ? null : path,
  }));
}

modulesRouter.get("/", async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  if (!enabled(req)) return void res.json({ enabled: false, modules: [] });
  try {
    const person = await chooser(req, res);
    if (person) res.json({ enabled: true, modules: present(await saved(person.profileId)) });
  } catch (error) {
    console.error("[modules] read failed", error);
    res.sendStatus(503);
  }
});

modulesRouter.put("/", async (req, res) => {
  if (!enabled(req)) return void res.sendStatus(404);
  const choice = choiceSchema.safeParse(req.body);
  if (!choice.success) return void res.sendStatus(400);
  try {
    const person = await chooser(req, res);
    if (!person) return;
    const on = new Set<string>(choice.data.on);
    // Turning the Life Book off must take effect there first. If it cannot, nothing is saved.
    const rows = await withLifeBookLock(pool, person.profileId, async (cx) => {
      const book = (await saved(person.profileId, cx)).find((row) => row.module_key === LIFE_BOOK);
      if (book?.selected && book.opened_at && !on.has(LIFE_BOOK)) {
        const config = lifeBookConfig();
        if (!config) throw new Error("Life Book is not configured");
        await switchLifeBook(config, false, { subject: person.profileId });
      }
      await cx.query(
        `insert into profile_modules (profile_id, module_key, selected)
         select $1, key, key = any($3::text[]) from unnest($2::text[]) as key
         on conflict (profile_id, module_key) do update set selected = excluded.selected, updated_at = now()`,
        [person.profileId, keys, [...on]],
      );
      return saved(person.profileId, cx);
    });
    res.json({ enabled: true, modules: present(rows) });
  } catch (error) {
    console.error("[modules] save failed", error);
    res.sendStatus(503);
  }
});

modulesRouter.post("/life-book/open", async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  if (testOwner() && !enabled(req)) return void res.status(404).json({ code: "ACCOUNT_REQUIRED" });
  const config = enabled(req) ? lifeBookConfig() : null;
  if (!config) return void res.sendStatus(404);
  try {
    const person = await chooser(req, res);
    if (!person) return;
    const { rows: [profile] } = await pool.query<{
      name: string | null; phone: string | null; timezone: string | null; confirmed: boolean; selected: boolean | null;
    }>(
      `select coalesce(nullif(trim(p.preferred_name), ''), nullif(trim(p.full_name), '')) as name, p.timezone,
              coalesce(nullif(trim(p.phone_number), ''), nullif(trim(p.whatsapp_number), '')) as phone,
              (p.proxy_initiator_id is null or p.elder_confirmed_at is not null) as confirmed, m.selected
       from profiles p left join profile_modules m on m.profile_id = p.id and m.module_key = $2
       where p.id = $1`,
      [person.profileId, LIFE_BOOK],
    );
    if (!profile?.selected) return void res.status(409).json({ code: "NOT_CHOSEN" });
    // The stories belong to the storyteller. A carer may choose the module but never opens it.
    const own = person.role === "elder" || (!person.role && person.profileId === req.user!.id);
    if (!own || !profile.confirmed) return void res.status(403).json({ code: "STORYTELLER_ONLY" });
    if (!profile.name) return void res.status(409).json({ code: "NAME_NEEDED" });
    // Written down first. If the answer from VYVA OS is lost, turning the module
    // off and closing the account still reach a book that may exist there.
    await pool.query(
      "update profile_modules set opened_at = coalesce(opened_at, now()) where profile_id = $1 and module_key = $2 and selected",
      [person.profileId, LIFE_BOOK],
    );
    const { name, timezone, phone } = profile;
    const opened = await withLifeBookLock(pool, person.profileId, async (cx) => {
      // The choice may have changed, or the account closed, while this waited.
      const book = (await saved(person.profileId, cx)).find((row) => row.module_key === LIFE_BOOK);
      if (!book?.selected || !book.opened_at) return false;
      await switchLifeBook(config, true, {
        subject: person.profileId, name, language: req.language, timezone, phone: lifeBookPhone(phone),
      });
      return true;
    });
    if (!opened) return void res.status(409).json({ code: "NOT_CHOSEN" });
    res.json({ url: lifeBookAddress(config, person.profileId) });
  } catch (error) {
    console.error("[modules] Life Book unavailable", error);
    res.sendStatus(503);
  }
});
