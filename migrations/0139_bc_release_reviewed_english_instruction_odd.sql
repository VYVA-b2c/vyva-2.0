-- 0139 — release the reviewed English Instruction Following and Odd One Out banks.
--
-- 0137 staged these 27 pointers inactive. This migration refuses to repair or
-- replace a conflicting row: every pointer, level and activity definition must
-- still match the reviewed set before either activity is made selectable.

do $$
declare
  invalid_pointers integer;
  invalid_levels integer;
  active_activities integer;
begin
  with expected as (
    select id, activity_key, engine_level, version
      from bc_editorial.voice_practice_current
     where activity_key in ('instruction_follow', 'odd_one_out')
       and locale = 'en-GB'
       and version = '2026-12-04.6-uk-editorial'
       and review_status = 'editorial_prototype'
       and scorer_key = 'accepted_phrase'
       and scorer_version = 2
       and max_points = 1
       and engine_level between 1 and 5
       and delivery_mode = 'voice'
  ), linked as (
    select e.*, c.id as pointer_id, c.activity_key as pointer_activity,
           c.level as pointer_level, c.language, c.payload, c.is_active,
           c.content_version, c.reviewed_at, c.reviewed_by
      from expected e
      left join public.bc_content_items c
        on c.payload->>'editorial_item_id' = e.id::text
  )
  select count(*) filter (
           where pointer_id is null
              or pointer_activity is distinct from activity_key
              or pointer_level is distinct from engine_level
              or language is distinct from 'en'
              or payload is distinct from jsonb_build_object('editorial_item_id', id)
              or is_active is distinct from false
              or content_version is distinct from version
              or reviewed_at is not null
              or reviewed_by is not null
         )
    into invalid_pointers
    from linked;

  select count(*) into invalid_levels
    from (
      select a.key, n.level
        from public.bc_activities a
       cross join generate_series(1, 5) n(level)
       where a.key in ('instruction_follow', 'odd_one_out')
    ) expected
    left join public.bc_activity_levels l
      on l.activity_key = expected.key and l.level = expected.level
   where l.activity_key is null
      or l.params is distinct from
         '{"delivery":"voice","difficulty_source":"content_level"}'::jsonb;

  select count(*) into active_activities
    from public.bc_activities
   where key in ('instruction_follow', 'odd_one_out') and is_active;

  if (select count(*) from bc_editorial.voice_practice_current
       where activity_key in ('instruction_follow', 'odd_one_out')
         and locale = 'en-GB' and version = '2026-12-04.6-uk-editorial') <> 27
     or invalid_pointers <> 0
     or invalid_levels <> 0
     or active_activities <> 0 then
    raise exception
      '0139: reviewed release preconditions failed (invalid pointers %, invalid levels %, active activities %)',
      invalid_pointers, invalid_levels, active_activities;
  end if;

  if exists (
    select 1
      from public.bc_programs p
      join public.bc_member_programs mp on mp.program_key = p.key
     cross join lateral jsonb_array_elements(p.slots) slot
     where p.is_active and mp.state = 'active'
       and slot->>'activityKey' in ('instruction_follow', 'odd_one_out')
  ) then
    raise exception '0139: an active enrollment already references a staged activity';
  end if;
end $$;

update public.bc_content_items
   set is_active = true,
       reviewed_at = now(),
       reviewed_by = 'owner_approval_2026-12-10'
 where activity_key in ('instruction_follow', 'odd_one_out')
   and is_active = false
   and content_version = '2026-12-04.6-uk-editorial';

update public.bc_activities
   set is_active = true
 where key in ('instruction_follow', 'odd_one_out')
   and is_active = false
   and scoring_type = 'accepted_phrase'
   and voice_capable = true
   and needs_screen = false
   and supports_screen = false;

do $$
declare
  instruction_rows integer;
  odd_rows integer;
  drift_rows integer;
begin
  select count(*) into instruction_rows
    from public.bc_content_items c
    join bc_editorial.voice_practice_items i
      on i.id::text = c.payload->>'editorial_item_id'
   where c.activity_key = 'instruction_follow'
     and c.is_active and c.reviewed_at is not null
     and c.reviewed_by = 'owner_approval_2026-12-10'
     and c.level = i.engine_level and c.language = 'en'
     and c.content_version = i.version;

  select count(*) into odd_rows
    from public.bc_content_items c
    join bc_editorial.voice_practice_items i
      on i.id::text = c.payload->>'editorial_item_id'
   where c.activity_key = 'odd_one_out'
     and c.is_active and c.reviewed_at is not null
     and c.reviewed_by = 'owner_approval_2026-12-10'
     and c.level = i.engine_level and c.language = 'en'
     and c.content_version = i.version;

  select count(*) into drift_rows
    from public.bc_content_drift
   where activity_key in ('instruction_follow', 'odd_one_out');

  if instruction_rows <> 12 or odd_rows <> 15 or drift_rows <> 0
     or (select count(*) from public.bc_activities
          where key in ('instruction_follow', 'odd_one_out') and is_active) <> 2 then
    raise exception
      '0139: reviewed release verification failed (instruction %, odd %, drift %)',
      instruction_rows, odd_rows, drift_rows;
  end if;
end $$;
