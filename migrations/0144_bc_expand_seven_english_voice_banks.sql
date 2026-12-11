-- 0144 — add sixty privately reviewed English items to each of seven Voice
-- activities. Prompts and scoring keys remain in the private editorial path.

do $$
declare source_rows integer; bad_rows integer; bad_levels integer; unsafe_enrollments integer; bank_digest text;
begin
  select count(*),count(*) filter(where locale<>'en-GB' or delivery_mode<>'voice'
    or engine_level not between 1 and 5 or review_status<>'editorial_prototype'
    or activity_key not in ('curious_minds','number_sequence','odd_one_out','opposites','remaining_items','target_count','word_order')
    or (activity_key in ('number_sequence','remaining_items') and (scorer_key<>'numeric_match' or scorer_version<>2 or max_points<>1))
    or (activity_key in ('odd_one_out','opposites','word_order') and (scorer_key<>'accepted_phrase' or scorer_version<>2 or max_points<>1))
    or (activity_key='target_count' and (scorer_key<>'spoken_count' or scorer_version<>2 or max_points<>1))
    or (activity_key='curious_minds' and (scorer_key<>'engagement_only' or scorer_version<>1 or max_points<>0)))
    into source_rows,bad_rows from bc_editorial.voice_practice_items
   where version='2026-12-11.2-seven-voice-broad-en';

  select md5(string_agg(content_hash,',' order by activity_key,engine_level,variant)) into bank_digest
    from bc_editorial.voice_practice_items where version='2026-12-11.2-seven-voice-broad-en';

  select count(*) into bad_levels from (
    select activity_key,engine_level,count(*) n from bc_editorial.voice_practice_items
     where version='2026-12-11.2-seven-voice-broad-en' group by 1,2
  ) x where n<>12;

  select count(distinct mp.id) into unsafe_enrollments from public.bc_programs p
  join public.bc_member_programs mp on mp.program_key=p.key
  cross join lateral jsonb_array_elements(p.slots) slot
  where p.is_active and mp.state='active' and slot->>'activityKey' in
    ('curious_minds','number_sequence','odd_one_out','opposites','remaining_items','target_count','word_order')
    and (mp.profile_id not in ('dev-synthetic-voice-program-v1','ce72c886-3403-45e6-a286-6b6e22ddc303')
      or not exists(select 1 from public.bc_sessions s where s.member_program_id=mp.id and s.is_synthetic)
      or exists(select 1 from public.bc_sessions s where s.member_program_id=mp.id and not s.is_synthetic)
      or exists(select 1 from public.bc_sessions s where s.member_program_id=mp.id
        and s.completed_at is null and not s.abandoned));

  if source_rows<>420 or bad_rows<>0 or bad_levels<>0 or unsafe_enrollments<>0
     or bank_digest<>'c643193862537e880cf31f39f0e5ff0a' then
    raise exception '0144 source gate failed (rows %, bad %, levels %, unsafe enrollments %, digest %)',source_rows,bad_rows,bad_levels,unsafe_enrollments,bank_digest;
  end if;
end $$;

insert into public.bc_content_items(activity_key,level,language,payload,is_active,content_version,reviewed_at,reviewed_by)
select activity_key,engine_level,'en',jsonb_build_object('editorial_item_id',id),true,version,now(),'owner_directed_expansion_2026-12-11'
from bc_editorial.voice_practice_items i
where version='2026-12-11.2-seven-voice-broad-en'
and not exists(select 1 from public.bc_content_items c where c.payload->>'editorial_item_id'=i.id::text);

do $$
declare new_rows integer; bad_links integer; drift_rows integer; bad_totals integer;
begin
  select count(*) into new_rows from public.bc_content_items where content_version='2026-12-11.2-seven-voice-broad-en' and is_active;
  select count(*) into bad_links from public.bc_content_items c join bc_editorial.voice_practice_items i on i.id::text=c.payload->>'editorial_item_id'
   where c.content_version='2026-12-11.2-seven-voice-broad-en' and (c.level<>i.engine_level or c.language<>'en' or not c.is_active);
  select count(*) into drift_rows from public.bc_content_drift where activity_key in
    ('curious_minds','number_sequence','odd_one_out','opposites','remaining_items','target_count','word_order');
  select count(*) into bad_totals from (values
    ('curious_minds',101),('number_sequence',110),('odd_one_out',75),('opposites',78),('remaining_items',110),('target_count',90),('word_order',90)
  ) expected(key,total) where (select count(*) from public.bc_content_items c where c.activity_key=expected.key and c.is_active)<>expected.total;
  if new_rows<>420 or bad_links<>0 or drift_rows<>0 or bad_totals<>0 then
    raise exception '0144 release failed (new %, links %, drift %, totals %)',new_rows,bad_links,drift_rows,bad_totals;
  end if;
end $$;
