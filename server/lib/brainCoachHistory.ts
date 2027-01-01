import type { Pool } from "pg";
import { z } from "zod";
import { NON_GAME_ACTIVITY_TYPES } from "../../shared/brainCoachAreas.js";

export const historyFilters = z
  .object({
    path: z.unknown().optional(), // Vercel catch-all routing parameter, never used for filtering.
    game: z.string().min(1).max(120).optional(),
    mode: z.enum(["voice", "touch", "mixed"]).optional(),
    level: z.coerce.number().int().positive().max(2147483647).optional(),
    from: z.string().datetime().optional(),
    until: z.string().datetime().optional(),
    page: z.coerce.number().int().min(1).max(10000000).default(1),
  })
  .strict()
  .refine(
    (f) => !f.from || !f.until || Date.parse(f.from) < Date.parse(f.until),
  );

// One snapshot for the filter choices, matching count and page. The only
// identity parameter comes from requireUser. Never send answers or metadata.
export async function readGameHistory(
  pool: Pool,
  userId: string,
  f: z.infer<typeof historyFilters>,
) {
  const size = 10;
  const result = await pool.query(
    `
    with games as (
      select id::text as id, activity_type as game,
        case when coalesce(metadata->>'responseMode',metadata->>'response_mode',metadata->>'mode')='mixed' then 'mixed'
          when source in ('voice','voice_program') or coalesce(metadata->>'responseMode',metadata->>'response_mode',metadata->>'mode') in ('voice','audio')
          then 'voice' else 'touch' end as mode,
        -- Project before filtering and pagination. Legacy difficulties stay on their recorded scale.
        case when activity_type='sequence_memory' and source='memory_game' and difficulty_scale='level'
          and coalesce(metadata->>'responseMode',metadata->>'response_mode',metadata->>'mode','touch') in ('touch','screen','keypad')
          and metadata->'sequenceVersion'='1'::jsonb and difficulty in (1,4,7,10,13,16)
          and metadata->'steps'=to_jsonb(3 + (difficulty - 1) / 3)
          then 1 + (difficulty - 1) / 3
        when difficulty_scale in ('level','tier') and difficulty>0
          and activity_type not in ('curious_minds','scent_memory','voice_practice') then difficulty end as level,
        played_at as played, completed and not abandoned as finished,
        case when source='think_touch' and completed and not abandoned then score end as correct,
        case when source='think_touch' and completed and not abandoned then accuracy_pct end as accuracy
      from public.cognitive_session_index
      where user_id=$1 and not (activity_type=any($2::text[]))
        and not exists (select 1 from unnest(array['syntheticFixture','synthetic','is_synthetic','isSynthetic']) as flags(k)
           where metadata->k in ('true'::jsonb,'"true"'::jsonb,'1'::jsonb))
      union all
      select 'voice:'||id::text,'voice_practice','voice',null,started_at,
        completed_at is not null and not abandoned,null,null
      from public.bc_sessions
      where profile_id=$1 and mode='voice' and is_synthetic=false and metadata->>'voice_api'='v1'
    ), matches as (
      select * from games where ($3::text is null or game=$3)
        and ($4::text is null or mode=$4)
        and ($5::int is null or level=$5)
        and ($6::timestamptz is null or played>=$6)
        and ($7::timestamptz is null or played<$7)
    ), distribution as (
      select game, count(*)::int as count from matches group by game
    ), page_rows as (
      select * from matches order by played desc,id desc limit $8 offset $9
    )
    select (select count(*)::int from matches) as total,
      coalesce((select json_agg(d order by d.count desc,d.game) from distribution d),'[]') as breakdown,
      coalesce((select json_agg(p order by played desc,id desc) from page_rows p),'[]') as sessions,
      coalesce((select json_agg(distinct game order by game) from games),'[]') as games,
      coalesce((select json_agg(distinct level order by level) from games where level is not null),'[]') as levels
  `,
    [
      userId,
      [...NON_GAME_ACTIVITY_TYPES],
      f.game ?? null,
      f.mode ?? null,
      f.level ?? null,
      f.from ?? null,
      f.until ?? null,
      size,
      (f.page - 1) * size,
    ],
  );
  return { ...result.rows[0], size };
}
