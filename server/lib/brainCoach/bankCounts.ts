import type { Pool } from "pg";

// One activity counts once across all languages, modes, levels and versions.
// Only the four totals leave the server. No profile, answers or game history.
export const bankCountsSql = `
  select a.category, count(distinct a.key)::int as games
  from public.bc_activities a
  where a.is_active and a.category in ('memory','focus','logic','growth')
    and exists (
      select 1 from public.bc_content_items c
      where c.activity_key=a.key and c.is_active
        and c.reviewed_at is not null and nullif(btrim(c.reviewed_by),'') is not null
    )
  group by a.category
`;

export async function bankCounts(pool: Pool) {
  const counts = { memory: 0, focus: 0, logic: 0, growth: 0 };
  const { rows } = await pool.query<{ category: keyof typeof counts; games: number }>(bankCountsSql);
  for (const { category, games } of rows) counts[category] = games;
  return counts;
}
