-- 0142 — release English Curious Minds as participation-only voice practice.
--
-- Only the 41 open-ended source prompts are released. The 50 factual hooks
-- and their answers stay private and unserved. A member response completes
-- the step with status `participated`, zero points available and no accuracy.

alter table public.bc_step_details
  drop constraint bc_step_details_status_check;
alter table public.bc_step_details
  add constraint bc_step_details_status_check check (
    status = any(array['confirmed','pending_review','skipped','technical_failure','participated'])
  );

alter table public.bc_step_details
  drop constraint bc_step_details_max_points_check;
alter table public.bc_step_details
  add constraint bc_step_details_max_points_check check (
    max_points > 0 or (status = 'participated' and max_points = 0)
  );

alter table bc_editorial.voice_practice_items
  drop constraint voice_practice_items_check;

alter table bc_editorial.voice_practice_items
  add constraint voice_practice_items_check check (
    (activity_key = 'reverse_digits' and scorer_key = 'ordered_tokens' and max_points = 1
      and answer_key ? 'sequence' and jsonb_typeof(answer_key->'sequence') = 'array')
    or
    (activity_key = 'immediate_story_recall' and answer_key ? 'details'
      and jsonb_array_length(answer_key->'details') = max_points
      and ((scorer_key = 'distinct_details' and max_points = 2)
        or (scorer_key = 'role_responses' and scorer_version = 3 and max_points between 1 and 3)))
    or
    (activity_key = any(array['opposites','word_order','odd_one_out','instruction_follow','spoken_riddles'])
      and scorer_key = 'accepted_phrase' and scorer_version = 2 and max_points = 1
      and jsonb_typeof(answer_key->'accept') = 'array'
      and jsonb_array_length(answer_key->'accept') >= 1
      and jsonb_typeof(answer_key->'primary') = 'string'
      and (answer_key->'accept') ? (answer_key->>'primary')
      and (not (answer_key ? 'reject') or jsonb_typeof(answer_key->'reject') = 'array')
      and (activity_key <> 'instruction_follow' or jsonb_array_length(answer_key->'reject') >= 1))
    or
    (activity_key = 'target_count' and scorer_key = 'spoken_count' and scorer_version = 2
      and max_points = 1 and jsonb_typeof(answer_key->'count') = 'number')
    or
    (activity_key = any(array['number_sequence','remaining_items'])
      and scorer_key = 'numeric_match' and scorer_version = 2 and max_points = 1
      and jsonb_typeof(answer_key->'number') = 'number'
      and (answer_key->>'number')::integer between 0 and 1000)
    or
    (activity_key = 'curious_minds' and scorer_key = 'engagement_only'
      and scorer_version = 1 and max_points = 0
      and answer_key = '{"participation":true}'::jsonb)
  );

do $$
declare invalid integer;
begin
  select count(*) into invalid
    from bc_editorial.curious_minds_items
   where version='2026-12-03.1' and locale='en-GB' and kind='prompt'
     and (prompt is null or btrim(prompt)='' or answer is not null
       or subtype not in ('alternate_uses','connections','what_if'));

  if (select count(*) from bc_editorial.curious_minds_items
       where version='2026-12-03.1' and locale='en-GB' and kind='prompt')<>41
     or invalid<>0
     or (select count(*) from bc_editorial.curious_minds_items
          where version='2026-12-03.1' and locale='en-GB' and kind='hook')<>50 then
    raise exception '0142: Curious Minds source changed (invalid prompts %) — review before release', invalid;
  end if;

  if exists (
    select 1
      from public.bc_programs p
      join public.bc_member_programs mp on mp.program_key=p.key
     cross join lateral jsonb_array_elements(p.slots) slot
     where p.is_active and mp.state='active'
       and slot->>'activityKey'='curious_minds'
  ) then
    raise exception '0142: an active enrollment already references Curious Minds';
  end if;
end $$;

insert into bc_editorial.voice_practice_seeds
  (version, seed_code, source_tier, category, subtype, source_locale,
   workbook_id, sheet_gid, source_row, source_cells)
select '2026-12-10.1-curious-en-participation', 'curious_minds', null,
       'Growth', 'Curious Minds participation', 'en-GB', null, null, null,
       jsonb_build_object(
         'source_version','2026-12-03.1',
         'source_items',41,
         'source_kind','prompt',
         'review_status','owner_approved_participation'
       )
on conflict (version,seed_code) do nothing;

with source as (
  select c.*,
         row_number() over (order by c.subtype,c.slot)::integer as release_variant
    from bc_editorial.curious_minds_items c
   where c.version='2026-12-03.1'
     and c.locale='en-GB'
     and c.kind='prompt'
     and c.answer is null
)
insert into bc_editorial.voice_practice_items
  (id,version,seed_code,locale,activity_key,delivery_mode,engine_level,
   prompt,scorer_key,scorer_version,max_points,answer_key,review_status,
   sheet_gid,source_row,variant,derives_from_source_id)
select md5(concat_ws('|','curious-participation',locale,subtype,slot))::uuid,
       '2026-12-10.1-curious-en-participation','curious_minds',locale,
       'curious_minds','voice',1+((release_variant-1)%5),prompt,
       'engagement_only',1,0,jsonb_build_object('participation',true),
       'editorial_prototype',null,slot,release_variant,
       coalesce(source_id::text,concat_ws(':','curious_minds',subtype,slot))
  from source
on conflict (id) do nothing;

update public.bc_activities
   set is_active=true,
       scoring_type='engagement_only'
 where key='curious_minds'
   and is_active=false
   and scoring_type='engagement_metadata'
   and voice_capable=true
   and needs_screen=false
   and supports_screen=false;

insert into public.bc_content_items
  (activity_key,level,language,payload,is_active,content_version,
   reviewed_at,reviewed_by)
select 'curious_minds',i.engine_level,'en',
       jsonb_build_object('editorial_item_id',i.id),true,i.version,
       now(),'owner_approval_2026-12-10'
  from bc_editorial.voice_practice_items i
 where i.activity_key='curious_minds'
   and i.locale='en-GB'
   and i.version='2026-12-10.1-curious-en-participation'
   and not exists (
     select 1 from public.bc_content_items c
      where c.payload->>'editorial_item_id'=i.id::text
   );

do $$
declare
  editorial_rows integer;
  runtime_rows integer;
  invalid_levels integer;
  drift_rows integer;
begin
  select count(*) into editorial_rows
    from bc_editorial.voice_practice_items
   where activity_key='curious_minds'
     and version='2026-12-10.1-curious-en-participation'
     and scorer_key='engagement_only' and scorer_version=1 and max_points=0
     and answer_key='{"participation":true}'::jsonb;

  select count(*) into runtime_rows
    from public.bc_content_items c
    join bc_editorial.voice_practice_items i
      on i.id::text=c.payload->>'editorial_item_id'
   where c.activity_key='curious_minds' and c.is_active
     and c.reviewed_at is not null and c.reviewed_by='owner_approval_2026-12-10'
     and c.level=i.engine_level and c.language='en' and c.content_version=i.version;

  select count(*) into invalid_levels from (
    select engine_level,count(*) items
      from bc_editorial.voice_practice_items
     where activity_key='curious_minds'
       and version='2026-12-10.1-curious-en-participation'
     group by engine_level
  ) levels where items not between 8 and 9;

  select count(*) into drift_rows
    from public.bc_content_drift where activity_key='curious_minds';

  if editorial_rows<>41 or runtime_rows<>41 or invalid_levels<>0 or drift_rows<>0
     or not exists (
       select 1 from public.bc_activities
        where key='curious_minds' and is_active and scoring_type='engagement_only'
     ) then
    raise exception
      '0142: Curious Minds release verification failed (editorial %, runtime %, levels %, drift %)',
      editorial_rows,runtime_rows,invalid_levels,drift_rows;
  end if;
end $$;
