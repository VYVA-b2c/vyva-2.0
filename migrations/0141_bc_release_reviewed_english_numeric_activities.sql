-- 0141 — release the privately reviewed English Number Sequences and
-- Remaining-Item Arithmetic banks. Migration 0140 and the private editorial
-- seed must exist first. Prompts and expected values never enter this repo.

do $$
declare
  invalid integer;
  duplicate_hashes integer;
  invalid_levels integer;
  correct_scores integer;
  wrong_scores integer;
begin
  select count(*) into invalid
    from bc_editorial.voice_practice_items
   where version = '2026-12-10.1-numeric-en-reviewed'
     and (locale <> 'en-GB' or delivery_mode <> 'voice'
       or activity_key not in ('number_sequence','remaining_items')
       or engine_level not between 1 and 5
       or scorer_key <> 'numeric_match' or scorer_version <> 2 or max_points <> 1
       or prompt is null or btrim(prompt) = ''
       or jsonb_typeof(answer_key->'number') <> 'number'
       or (answer_key->>'number')::integer not between 0 and 1000
       or content_hash is null or item_family_id is null);

  select count(*) into duplicate_hashes from (
    select content_hash
      from bc_editorial.voice_practice_items
     where version = '2026-12-10.1-numeric-en-reviewed'
     group by content_hash having count(*) > 1
  ) duplicates;

  select count(*) into invalid_levels from (
    select activity_key, engine_level, count(*) items
      from bc_editorial.voice_practice_items
     where version = '2026-12-10.1-numeric-en-reviewed'
     group by activity_key, engine_level
  ) levels where items <> 10;

  select count(*) filter (
           where bc_editorial.voice_rehearsal_score(id, answer_key->>'number') = 1),
         count(*) filter (
           where bc_editorial.voice_rehearsal_score(
             id, ((answer_key->>'number')::integer + 1)::text
           ) = 0)
    into correct_scores, wrong_scores
    from bc_editorial.voice_practice_items
   where version = '2026-12-10.1-numeric-en-reviewed';

  if (select count(*) from bc_editorial.voice_practice_items
       where version='2026-12-10.1-numeric-en-reviewed'
         and activity_key='number_sequence') <> 50
     or (select count(*) from bc_editorial.voice_practice_items
       where version='2026-12-10.1-numeric-en-reviewed'
         and activity_key='remaining_items') <> 50
     or invalid <> 0 or duplicate_hashes <> 0 or invalid_levels <> 0
     or correct_scores <> 100 or wrong_scores <> 100 then
    raise exception
      '0141: numeric editorial bank failed review gate (invalid %, duplicates %, levels %, correct %, wrong %)',
      invalid, duplicate_hashes, invalid_levels, correct_scores, wrong_scores;
  end if;

  if exists (
    select 1
      from public.bc_programs p
      join public.bc_member_programs mp on mp.program_key = p.key
     cross join lateral jsonb_array_elements(p.slots) slot
     where p.is_active and mp.state = 'active'
       and slot->>'activityKey' in ('number_sequence','remaining_items')
  ) then
    raise exception '0141: an active enrollment already references a numeric activity';
  end if;
end $$;

update public.bc_activities
   set is_active = true
 where key in ('number_sequence','remaining_items')
   and is_active = false
   and scoring_type = 'numeric_match'
   and voice_capable = true
   and needs_screen = false
   and supports_screen = false;

insert into public.bc_content_items
  (activity_key, level, language, payload, is_active, content_version,
   reviewed_at, reviewed_by)
select i.activity_key, i.engine_level, 'en',
       jsonb_build_object('editorial_item_id', i.id), true, i.version,
       now(), 'owner_approval_2026-12-10'
  from bc_editorial.voice_practice_items i
 where i.version = '2026-12-10.1-numeric-en-reviewed'
   and i.activity_key in ('number_sequence','remaining_items')
   and i.locale = 'en-GB'
   and not exists (
     select 1 from public.bc_content_items c
      where c.payload->>'editorial_item_id' = i.id::text
   );

do $$
declare
  sequence_rows integer;
  remaining_rows integer;
  drift_rows integer;
begin
  select count(*) filter (where c.activity_key='number_sequence'),
         count(*) filter (where c.activity_key='remaining_items')
    into sequence_rows, remaining_rows
    from public.bc_content_items c
    join bc_editorial.voice_practice_items i
      on i.id::text = c.payload->>'editorial_item_id'
   where c.activity_key in ('number_sequence','remaining_items')
     and c.is_active and c.reviewed_at is not null
     and c.reviewed_by='owner_approval_2026-12-10'
     and c.level=i.engine_level and c.language='en'
     and c.content_version=i.version
     and i.version='2026-12-10.1-numeric-en-reviewed';

  select count(*) into drift_rows
    from public.bc_content_drift
   where activity_key in ('number_sequence','remaining_items');

  if sequence_rows<>50 or remaining_rows<>50 or drift_rows<>0
     or (select count(*) from public.bc_activities
          where key in ('number_sequence','remaining_items') and is_active)<>2 then
    raise exception
      '0141: numeric release verification failed (sequence %, remaining %, drift %)',
      sequence_rows, remaining_rows, drift_rows;
  end if;
end $$;
