-- 0143 — broaden English Instruction Following from one narrow pattern to a
-- multi-mechanic voice bank. The answer-bearing source is loaded through the
-- private review path before this migration; no prompt or scoring key is
-- stored in the public repository.

do $$
declare
  source_rows integer;
  invalid_rows integer;
  invalid_levels integer;
  mechanic_count integer;
  old_active integer;
begin
  select count(*), count(*) filter (
           where locale<>'en-GB' or delivery_mode<>'voice'
              or engine_level not between 1 and 5
              or scorer_key<>'accepted_phrase' or scorer_version<>2
              or max_points<>1 or review_status<>'editorial_prototype'
         )
    into source_rows,invalid_rows
    from bc_editorial.voice_practice_items
   where activity_key='instruction_follow'
     and version='2026-12-10.2-instruction-broad-en';

  select count(*) into invalid_levels from (
    select engine_level,count(*) items
      from bc_editorial.voice_practice_items
     where activity_key='instruction_follow'
       and version='2026-12-10.2-instruction-broad-en'
     group by engine_level
  ) levels where items<>12;

  select count(distinct split_part(derives_from_source_id,':',2))
    into mechanic_count
    from bc_editorial.voice_practice_items
   where activity_key='instruction_follow'
     and version='2026-12-10.2-instruction-broad-en';

  select count(*) into old_active
    from public.bc_content_items c
    join bc_editorial.voice_practice_items i
      on i.id::text=c.payload->>'editorial_item_id'
   where c.activity_key='instruction_follow' and c.is_active
     and i.version='2026-12-04.6-uk-editorial';

  if source_rows<>60 or invalid_rows<>0 or invalid_levels<>0
     or mechanic_count<10 or old_active<>12 then
    raise exception
      '0143: broad Instruction Following source is incomplete or conflicting (source %, invalid %, levels %, mechanics %, previous %)',
      source_rows,invalid_rows,invalid_levels,mechanic_count,old_active;
  end if;

  if exists (
    select 1
      from public.bc_programs p
      join public.bc_member_programs mp on mp.program_key=p.key
     cross join lateral jsonb_array_elements(p.slots) slot
     where p.is_active and mp.state='active'
       and slot->>'activityKey'='instruction_follow'
  ) then
    raise exception '0143: active enrollment references Instruction Following; broaden through a reviewed program version';
  end if;
end $$;

insert into public.bc_content_items
  (activity_key,level,language,payload,is_active,content_version,
   reviewed_at,reviewed_by)
select 'instruction_follow',i.engine_level,'en',
       jsonb_build_object('editorial_item_id',i.id),true,i.version,
       now(),'owner_directed_broadening_2026-12-10'
  from bc_editorial.voice_practice_items i
 where i.activity_key='instruction_follow'
   and i.locale='en-GB'
   and i.version='2026-12-10.2-instruction-broad-en'
   and i.scorer_key='accepted_phrase' and i.scorer_version=2
   and i.max_points=1 and i.engine_level between 1 and 5
   and not exists (
     select 1 from public.bc_content_items c
      where c.payload->>'editorial_item_id'=i.id::text
   );

do $$
declare
  new_runtime integer;
  total_runtime integer;
  invalid_links integer;
  drift_rows integer;
begin
  select count(*) into new_runtime
    from public.bc_content_items c
    join bc_editorial.voice_practice_items i
      on i.id::text=c.payload->>'editorial_item_id'
   where c.activity_key='instruction_follow' and c.is_active
     and c.content_version='2026-12-10.2-instruction-broad-en'
     and c.reviewed_by='owner_directed_broadening_2026-12-10'
     and c.reviewed_at is not null;

  select count(*) into total_runtime
    from public.bc_content_items
   where activity_key='instruction_follow' and is_active;

  select count(*) into invalid_links
    from public.bc_content_items c
    join bc_editorial.voice_practice_items i
      on i.id::text=c.payload->>'editorial_item_id'
   where c.activity_key='instruction_follow'
     and c.content_version='2026-12-10.2-instruction-broad-en'
     and (c.level<>i.engine_level or c.language<>'en'
       or c.content_version<>i.version or not c.is_active);

  select count(*) into drift_rows
    from public.bc_content_drift where activity_key='instruction_follow';

  if new_runtime<>60 or total_runtime<>72 or invalid_links<>0 or drift_rows<>0
     or not exists (
       select 1 from public.bc_activities
        where key='instruction_follow' and is_active
          and voice_capable and scoring_type='accepted_phrase'
     ) then
    raise exception
      '0143: broad Instruction Following release failed (new %, total %, invalid %, drift %)',
      new_runtime,total_runtime,invalid_links,drift_rows;
  end if;
end $$;
