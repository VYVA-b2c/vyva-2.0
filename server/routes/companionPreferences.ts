import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import type { Request, Response } from "express";
import { db } from "../db.js";
import { withAccountAudit } from "../lib/accountAudit.js";
import { overrides, readInterests, validTopics, type Section } from "../lib/companionPreferences.js";

type Owner = {
  id: string; nickname: string | null; phone: string | null;
  language: string; country_code: string | null; section: Section | null;
};

// Explicit, active self membership only. Never resolve a person from contact data.
export function ownerQuery(actor: string, expected: string) {
  return sql`select p.id, coalesce(nullif(p.preferred_name,''),split_part(trim(p.full_name),' ',1)) as nickname,
    coalesce(nullif(p.phone_number,''),p.whatsapp_number) as phone,
    coalesce(p.language_preference,p.language) as language, p.country_code,
    p.data_sharing_consent->'hobbies' as section
    from users u join profiles p on p.id=u.active_profile_id
    join profile_memberships m on m.user_id=u.id and m.profile_id=p.id
    where u.id=${actor} and p.id=${expected} and p.account_status='enabled'
      and p.disabled_at is null and m.status='active' and m.role='elder'
    for update of u,p,m`;
}

// Only disclose the supported catalogue, never the address or free-form country text.
function medicineCountry(country: string | null) {
  switch (country?.trim().toUpperCase()) {
    case "ES": case "ESP": case "SPAIN": case "ESPAÑA": case "ESPAGNE": case "SPANIEN": case "ESPANHA": return "ES";
    case "FR": case "FRA": case "FRANCE": case "FRANCIA": case "FRANKREICH": case "FRANÇA": return "FR";
    default: return "";
  }
}

function version(row: Owner) {
  return createHash("sha256").update(JSON.stringify(row)).digest("hex");
}

export async function companionPreferences(req: Request, res: Response) {
  res.set("Cache-Control", "private, no-store");
  if (process.env.ACCOUNT_ACTIVITIES_ENABLED !== "true") return res.sendStatus(404);
  const actor = req.user?.id;
  if (!actor) return res.sendStatus(401);
  const expected = req.get("X-VYVA-Profile");
  if (!expected || expected.length > 128) return res.sendStatus(400);
  const write = req.method === "PATCH";
  const {topics, revision} = req.body ?? {};
  if (write && (!validTopics(topics) || typeof revision !== "string" ||
      Object.keys(req.body).some(key => !["topics", "revision"].includes(key)))) {
    return res.sendStatus(400);
  }
  try {
    const result = await withAccountAudit(db, async tx => {
      const {rows} = await tx.execute<Owner>(ownerQuery(actor, expected));
      if (rows.length !== 1) return {status: 403};
      const row = rows[0];
      const section = row.section ?? {};
      if (typeof section !== "object" || Array.isArray(section) ||
          (section.hobbies != null && !Array.isArray(section.hobbies)) ||
          (section.companion != null && (!validTopics(section.companion.include) ||
            !validTopics(section.companion.exclude)))) return {status: 409};
      if (write) {
        if (version(row) !== revision) return {status: 409};
        const updated = {...section, companion: overrides(section, topics)};
        const saved = await tx.execute<Owner>(sql`update profiles set
          data_sharing_consent=jsonb_set(coalesce(data_sharing_consent,'{}'::jsonb),
            '{hobbies}',${JSON.stringify(updated)}::jsonb), updated_at=now()
          where id=${row.id} returning data_sharing_consent->'hobbies' as section`);
        row.section = saved.rows[0].section;
      }
      return {status: 200, data: {
        ...readInterests(row.section ?? {}), revision: version(row),
        medicineCountry: medicineCountry(row.country_code),
        nickname: row.nickname ?? "", language: row.language, phone: row.phone ?? "",
      }};
    });
    if (!result.data) return res.sendStatus(result.status);
    return res.json(result.data);
  } catch {
    return res.sendStatus(503);
  }
}
