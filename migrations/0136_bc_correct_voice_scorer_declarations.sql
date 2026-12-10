-- 0136 — align activity metadata with the scorer used by released content.
--
-- The runtime selects the scorer from bc_editorial.voice_practice_items, so
-- these declarations do not change scoring behaviour. They are still part of
-- the content contract and the drift report correctly treats disagreement as
-- a defect. Update only the three known stale values and fail closed if the
-- stored state is anything else.

update public.bc_activities
   set scoring_type = case key
     when 'word_order' then 'accepted_phrase'
     when 'target_count' then 'spoken_count'
     when 'opposites' then 'accepted_phrase'
   end
 where (key = 'word_order' and scoring_type = 'ordered_tokens')
    or (key = 'target_count' and scoring_type = 'count_match')
    or (key = 'opposites' and scoring_type = 'accepted_answers');

do $$
declare diffs text;
begin
  with expected(key, scoring_type) as (
    values
      ('word_order', 'accepted_phrase'),
      ('target_count', 'spoken_count'),
      ('opposites', 'accepted_phrase')
  )
  select string_agg(
           e.key || ' declares ' || coalesce(a.scoring_type, 'null') ||
           ', expected ' || e.scoring_type,
           '; ' order by e.key
         )
    into diffs
    from expected e
    left join public.bc_activities a on a.key = e.key
   where a.key is null or a.scoring_type is distinct from e.scoring_type;

  if diffs is not null then
    raise exception '0136: scorer declarations were not reconciled — %', diffs;
  end if;

  with expected(key, scoring_type) as (
    values
      ('word_order', 'accepted_phrase'),
      ('target_count', 'spoken_count'),
      ('opposites', 'accepted_phrase')
  )
  select string_agg(
           distinct e.key || ' declares ' || e.scoring_type ||
           ' but editorial uses ' || v.scorer_key,
           '; ' order by e.key || ' declares ' || e.scoring_type ||
                         ' but editorial uses ' || v.scorer_key
         )
    into diffs
    from expected e
    join bc_editorial.voice_practice_items v on v.activity_key = e.key
   where v.engine_level is not null
     and v.scorer_key is distinct from e.scoring_type;

  if diffs is not null then
    raise exception '0136: levelled editorial content disagrees with the corrected contract — %', diffs;
  end if;
end $$;
