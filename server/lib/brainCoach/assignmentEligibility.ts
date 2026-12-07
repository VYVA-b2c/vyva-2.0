import type { Pool } from "pg";
import {
  BRAIN_COACH_ASSIGNMENT_SCHEMA_VERSION,
  BRAIN_COACH_TAXONOMY_VERSION,
  brainCoachEligibleActivitySchema,
  compileBrainCoachAssignment,
  type BrainCoachAssignmentIntent,
  type BrainCoachCompiledAssignment,
  type BrainCoachEligibleActivity,
} from "../../../shared/brainCoachAssignment.js";

type QueryPool = Pick<Pool, "query">;

/**
 * Read-only release inventory. Voice repeats the same release/scorer gates as
 * VoiceSessions; Touch deliberately excludes those editorial pointer rows.
 */
export const BRAIN_COACH_ASSIGNMENT_INVENTORY_SQL = `
with touch_inventory as (
  select a.key::text as activity_key,
         c.content_version::text as content_version,
         a.area::text as area,
         'touch'::text as mode,
         coalesce(c.language, '*')::text as language,
         c.level::int as level,
         count(c.id)::int as released_content_count
    from public.bc_activities a
    join public.bc_content_items c on c.activity_key = a.key
   where a.is_active = true
     and a.key in ('face_name_match', 'number_trails')
     and c.is_active = true
     and not coalesce(c.payload ? 'editorial_item_id', false)
   group by a.key, c.content_version, a.area, coalesce(c.language, '*'), c.level
), voice_inventory as (
  select a.key::text as activity_key,
         c.content_version::text as content_version,
         a.area::text as area,
         'voice'::text as mode,
         i.locale::text as language,
         c.level::int as level,
         count(c.id)::int as released_content_count
    from public.bc_activities a
    join public.bc_content_items c on c.activity_key = a.key
    join bc_editorial.voice_practice_items i
      on i.id::text = c.payload->>'editorial_item_id'
     and i.activity_key = c.activity_key
     and i.version = c.content_version
     and i.engine_level = c.level
   where a.is_active = true
     and a.voice_capable = true
     and a.needs_screen = false
     and a.key in ('reverse_digits', 'immediate_story_recall')
     and c.is_active = true
     and i.delivery_mode = 'voice'
     and c.language in (i.locale, split_part(i.locale, '-', 1))
     and (
       (i.scorer_key in ('ordered_tokens', 'spoken_count', 'accepted_phrase') and i.max_points = 1)
       or (i.scorer_key = 'role_responses' and i.scorer_version = 3)
     )
   group by a.key, c.content_version, a.area, i.locale, c.level
)
select activity_key, content_version, area, mode, language, level, released_content_count,
       true as active, true as released
  from touch_inventory
union all
select activity_key, content_version, area, mode, language, level, released_content_count,
       true as active, true as released
  from voice_inventory
order by mode, activity_key, content_version, level, language
`;

export async function loadBrainCoachAssignmentInventory(pool: QueryPool): Promise<BrainCoachEligibleActivity[]> {
  const result = await pool.query(BRAIN_COACH_ASSIGNMENT_INVENTORY_SQL);
  return result.rows.map((row) => brainCoachEligibleActivitySchema.parse({
    activityKey: row.activity_key,
    contentVersion: row.content_version,
    area: row.area,
    mode: row.mode,
    language: row.language,
    level: Number(row.level),
    releasedContentCount: Number(row.released_content_count),
    active: row.active === true,
    released: row.released === true,
  }));
}

export async function previewBrainCoachAssignment(
  pool: QueryPool,
  intent: BrainCoachAssignmentIntent,
): Promise<BrainCoachCompiledAssignment> {
  const inventory = await loadBrainCoachAssignmentInventory(pool);
  return compileBrainCoachAssignment(intent, inventory);
}

export function unavailableBrainCoachAssignmentPreview(
  intent: BrainCoachAssignmentIntent,
): BrainCoachCompiledAssignment {
  return {
    schemaVersion: BRAIN_COACH_ASSIGNMENT_SCHEMA_VERSION,
    taxonomyVersion: BRAIN_COACH_TAXONOMY_VERSION,
    status: "red",
    intent,
    modes: {},
    issues: [{
      severity: "blocker",
      code: "inventory_unavailable",
      message: "Released activity eligibility could not be checked",
    }],
  };
}
