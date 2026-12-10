-- 0137 — stage the reviewed-set candidates for the two newly registered
-- English voice activities. This creates level definitions and INACTIVE
-- runtime pointers only. It does not activate an activity, item or program.

insert into public.bc_activity_levels (activity_key, level, params)
select activity_key, level,
       '{"delivery":"voice","difficulty_source":"content_level"}'::jsonb
  from (values ('instruction_follow'), ('odd_one_out')) a(activity_key)
 cross join generate_series(1, 5) levels(level)
on conflict (activity_key, level) do nothing;

do $$
declare diffs text;
begin
  with want as (
    select a.activity_key, levels.level
      from (values ('instruction_follow'), ('odd_one_out')) a(activity_key)
     cross join generate_series(1, 5) levels(level)
  )
  select string_agg(want.activity_key || ' level ' || want.level,
                    ', ' order by want.activity_key, want.level)
    into diffs
    from want
    left join public.bc_activity_levels l
      on l.activity_key = want.activity_key and l.level = want.level
   where l.activity_key is null
      or l.params is distinct from
         '{"delivery":"voice","difficulty_source":"content_level"}'::jsonb;

  if diffs is not null then
    raise exception '0137: missing or conflicting voice level definitions — %', diffs;
  end if;
end $$;
do $$
declare
  instruction_count int;
  odd_count int;
  invalid_count int;
begin
  select count(*) filter (where activity_key = 'instruction_follow'),
         count(*) filter (where activity_key = 'odd_one_out'),
         count(*) filter (
           where locale <> 'en-GB'
              or version <> '2026-12-04.6-uk-editorial'
              or review_status <> 'editorial_prototype'
              or scorer_key <> 'accepted_phrase'
              or scorer_version <> 2
              or max_points <> 1
              or engine_level not between 1 and 5
              or delivery_mode <> 'voice'
         )
    into instruction_count, odd_count, invalid_count
    from bc_editorial.voice_practice_items
   where activity_key in ('instruction_follow', 'odd_one_out');

  if instruction_count <> 12 or odd_count <> 15 or invalid_count <> 0 then
    raise exception
      '0137: editorial candidate set changed (instruction %, odd %, invalid %); review the new bank before staging',
      instruction_count, odd_count, invalid_count;
  end if;
end $$;
insert into public.bc_content_items
  (activity_key, level, language, payload, is_active, content_version,
   reviewed_at, reviewed_by)
select i.activity_key, i.engine_level, 'en',
       jsonb_build_object('editorial_item_id', i.id),
       false, i.version, null, null
  from bc_editorial.voice_practice_items i
 where i.activity_key in ('instruction_follow', 'odd_one_out')
   and i.locale = 'en-GB'
   and i.version = '2026-12-04.6-uk-editorial'
   and i.review_status = 'editorial_prototype'
   and i.scorer_key = 'accepted_phrase'
   and i.scorer_version = 2
   and i.max_points = 1
   and i.engine_level between 1 and 5
   and i.delivery_mode = 'voice'
   and not exists (
     select 1 from public.bc_content_items c
      where c.payload->>'editorial_item_id' = i.id::text
   );

do $$
declare
  pointers int;
  distinct_sources int;
  invalid int;
  active_activities int;
begin
  with expected as (
    select * from bc_editorial.voice_practice_items
     where activity_key in ('instruction_follow', 'odd_one_out')
       and locale = 'en-GB'
       and version = '2026-12-04.6-uk-editorial'
  ), linked as (
    select e.id editorial_id, e.activity_key expected_activity,
           e.engine_level expected_level, e.version expected_version,
           c.*
      from expected e
      left join public.bc_content_items c
        on c.payload->>'editorial_item_id' = e.id::text
  )
  select count(*) filter (where id is not null),
         count(distinct editorial_id) filter (where id is not null),
         count(*) filter (
           where id is null
              or activity_key is distinct from expected_activity
              or level is distinct from expected_level
              or language is distinct from 'en'
              or payload is distinct from jsonb_build_object('editorial_item_id', editorial_id)
              or is_active is distinct from false
              or content_version is distinct from expected_version
              or reviewed_at is not null
              or reviewed_by is not null
         )
    into pointers, distinct_sources, invalid
    from linked;

  select count(*) into active_activities
    from public.bc_activities
   where key in ('instruction_follow', 'odd_one_out') and is_active;

  if pointers <> 27 or distinct_sources <> 27 or invalid <> 0 then
    raise exception
      '0137: staged pointers are incomplete, duplicated or conflicting (rows %, sources %, invalid %)',
      pointers, distinct_sources, invalid;
  end if;
  if active_activities <> 0 then
    raise exception '0137: staged activities must remain inactive; found % active', active_activities;
  end if;
end $$;
