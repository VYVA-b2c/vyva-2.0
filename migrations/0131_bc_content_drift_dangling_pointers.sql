-- 0131 — the drift report must not lose a pointer whose editorial row is gone.
--
-- THE HOLE, found by Codex on #1363
--
-- 0130's `pointer` CTE inner-joins `bc_editorial.voice_practice_items` on
-- `payload->>'editorial_item_id'`. That reference lives inside JSON, so no
-- foreign key constrains it (0122 defines `payload` as plain jsonb) and
-- nothing stops an editorial row being deleted, or a pointer carrying an id
-- that never existed.
--
-- When that happens the inner join drops the pointer from EVERY finding. The
-- report does not merely miss it — the per-activity counts FALL, so the
-- ratchet in `scripts/check-bc-content-drift.mjs` reports an improvement, and
-- `-- --update` would then bake the lower number in as the new baseline.
-- Meanwhile `listContentItems` still selects that pointer (it never joins
-- editorial) while `ACTIVE_VOICE_QUESTION_SQL` refuses it, so the member gets
-- a broken session. A silent regression reported as progress is worse than no
-- report, and this is the exact failure class the view was written to catch.
--
-- None are dangling today: 1,968 active pointer rows, 0 unmatched. This closes
-- the hole before it is exercised rather than after.
--
-- WHY A LEFT JOIN IS NOT A ONE-WORD CHANGE
--
-- With the editorial columns null, two of 0130's branches evaluate TRUE and
-- would mislabel a dangling pointer:
--
--   * `superseded_no_replacement` tests `engine_level is null and not exists
--     (levelled copy of content_hash)`. Null level, null hash — both hold, so
--     a dangling pointer would be reported as content that exists nowhere
--     else, which is the one finding that argues against retiring a row.
--   * `alignment_gap` tests `language is distinct from split_part(locale,…)`.
--     `split_part(null)` is null, so any non-null language is DISTINCT FROM
--     it and every dangling pointer would claim a language mismatch.
--
-- Both are now guarded on `editorial_id is not null`. The other two branches
-- are null-safe already (`s.content_hash = null` is never true;
-- `scorer_key <> scoring_type` is null, not true) but carry the same guard so
-- the intent is readable rather than inferred.
--
-- The CTE also gains `c.payload ? 'editorial_item_id'`. Without it the left
-- join would pull in the 5,600 native touch rows, which legitimately have no
-- editorial source and would all surface as missing. A pointer is a row that
-- CLAIMS an editorial source; a touch item does not.

create or replace view public.bc_content_drift as
with pointer as (
  select c.id as runtime_id, c.activity_key, c.level, c.language, c.content_version,
         c.reviewed_by, a.scoring_type, a.is_active as activity_active,
         c.payload->>'editorial_item_id' as claimed_editorial_id,
         v.id as editorial_id, v.content_hash, v.version, v.locale,
         v.engine_level, v.scorer_key, v.scorer_version
  from public.bc_content_items c
  join public.bc_activities a on a.key = c.activity_key
  -- LEFT, so a pointer survives the loss of its editorial row and is reported
  -- rather than silently dropped.
  left join bc_editorial.voice_practice_items v
    on v.id::text = c.payload->>'editorial_item_id'
  where c.is_active
    -- Only rows that claim an editorial source. Native touch items do not.
    and c.payload ? 'editorial_item_id'
)
select 'missing_editorial_source'::text as finding, p.activity_key, p.runtime_id,
       p.language, p.level, null::text as editorial_version,
       'pointer references editorial item ' || coalesce(p.claimed_editorial_id, 'null')
         || ', which does not exist; the engine path still serves this row and the voice reader refuses it'
         as note
  from pointer p
 where p.editorial_id is null

union all
select 'superseded_with_replacement'::text, p.activity_key, p.runtime_id,
       p.language, p.level, p.version,
       'same content is levelled elsewhere; retiring the pointer loses nothing'
  from pointer p
 where p.editorial_id is not null
   and p.engine_level is null
   and exists (select 1 from bc_editorial.voice_practice_items s
               where s.content_hash = p.content_hash and s.engine_level is not null)

union all
select 'superseded_no_replacement'::text, p.activity_key, p.runtime_id,
       p.language, p.level, p.version,
       'no levelled copy anywhere; retiring the pointer removes this content'
  from pointer p
 where p.editorial_id is not null
   and p.engine_level is null
   and not exists (select 1 from bc_editorial.voice_practice_items s
                   where s.content_hash = p.content_hash and s.engine_level is not null)

union all
select 'scorer_contract_mismatch'::text, p.activity_key, p.runtime_id,
       p.language, p.level, p.version,
       'editorial scorer ' || p.scorer_key || ' v' || p.scorer_version
         || ' but activity declares ' || p.scoring_type
  from pointer p
 where p.editorial_id is not null
   and p.scoring_type is not null
   and p.scorer_key <> p.scoring_type

union all
select 'alignment_gap'::text, p.activity_key, p.runtime_id,
       p.language, p.level, p.version,
       concat_ws('; ',
         case when p.language is distinct from split_part(p.locale, '-', 1)
              then 'language ' || coalesce(p.language, 'null') || ' vs locale ' || p.locale end,
         case when p.content_version is distinct from p.version
              then 'content_version ' || p.content_version || ' vs ' || p.version end,
         case when p.engine_level is null
              then 'pointer asserts level ' || p.level || ' but editorial level is null'
              when p.engine_level is distinct from p.level
              then 'level ' || p.level || ' vs editorial ' || p.engine_level end)
  from pointer p
 where p.editorial_id is not null
   and (p.language is distinct from split_part(p.locale, '-', 1)
        or p.content_version is distinct from p.version
        or p.engine_level is distinct from p.level)

union all
select 'active_activity_no_content'::text, a.key, null::uuid, null::text, null::integer, null::text,
       case when a.scoring_type = 'engagement_metadata'
            then 'procedural or engagement activity; may legitimately have no item rows'
            else 'registered and active with nothing servable' end
  from public.bc_activities a
 where a.is_active
   and not exists (select 1 from public.bc_content_items c
                   where c.activity_key = a.key and c.is_active);

comment on view public.bc_content_drift is
  'Reconciles bc_content_items pointer rows against bc_editorial.voice_practice_items. '
  'Left-joined on purpose (0131): a pointer whose editorial row is missing is reported as '
  'missing_editorial_source rather than dropped, because dropping it lowers the counts and '
  'the ratchet would read that as an improvement.';
