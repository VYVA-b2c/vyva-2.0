-- 0146 — release the owner-authorized, AI-reviewed French and European
-- Portuguese banks for seven Voice activities. No independent native-speaker
-- certification is claimed. Prompts and scoring keys stay private.

do $$
declare source_rows integer; bad_rows integer; bad_levels integer;
        seed_rows integer; bad_seeds integer; unsafe_enrollments integer;
        fr_digest text; pt_digest text;
begin
  select count(*),count(*) filter(where
    (version='2026-12-11.2-seven-voice-fr-ai-reviewed' and locale<>'fr-FR') or
    (version='2026-12-11.2-seven-voice-pt-ai-reviewed' and locale<>'pt-PT') or
    delivery_mode<>'voice' or engine_level not between 1 and 5 or
    review_status<>'editorial_prototype' or
    activity_key not in ('curious_minds','number_sequence','odd_one_out','opposites','remaining_items','target_count','word_order') or
    (activity_key in ('number_sequence','remaining_items') and (scorer_key<>'numeric_match' or scorer_version<>2 or max_points<>1)) or
    (activity_key in ('odd_one_out','opposites','word_order') and (scorer_key<>'accepted_phrase' or scorer_version<>2 or max_points<>1)) or
    (activity_key='target_count' and (scorer_key<>'spoken_count' or scorer_version<>2 or max_points<>1)) or
    (activity_key='curious_minds' and (scorer_key<>'engagement_only' or scorer_version<>1 or max_points<>0)))
    into source_rows,bad_rows
    from bc_editorial.voice_practice_items
   where version in ('2026-12-11.2-seven-voice-fr-ai-reviewed','2026-12-11.2-seven-voice-pt-ai-reviewed');

  select count(*) into bad_levels from (
    select version,activity_key,engine_level,count(*) n
      from bc_editorial.voice_practice_items
     where version in ('2026-12-11.2-seven-voice-fr-ai-reviewed','2026-12-11.2-seven-voice-pt-ai-reviewed')
     group by 1,2,3
  ) x where n<>12;

  select count(*),count(*) filter(where subtype<>'Owner-authorized AI review'
      or source_cells->>'review_status'<>'owner_authorized_ai_review_no_independent_native'
      or source_cells->>'source_version'<>'2026-12-11.3-seven-voice-broad-en')
    into seed_rows,bad_seeds
    from bc_editorial.voice_practice_seeds
   where version in ('2026-12-11.2-seven-voice-fr-ai-reviewed','2026-12-11.2-seven-voice-pt-ai-reviewed');

  select md5(string_agg(content_hash,',' order by activity_key,engine_level,variant)) into fr_digest
    from bc_editorial.voice_practice_items where version='2026-12-11.2-seven-voice-fr-ai-reviewed';
  select md5(string_agg(content_hash,',' order by activity_key,engine_level,variant)) into pt_digest
    from bc_editorial.voice_practice_items where version='2026-12-11.2-seven-voice-pt-ai-reviewed';

  select count(distinct mp.id) into unsafe_enrollments
    from public.bc_programs p
    join public.bc_member_programs mp on mp.program_key=p.key
    cross join lateral jsonb_array_elements(p.slots) slot
   where p.is_active and mp.state='active'
     and slot->>'activityKey' in ('curious_minds','number_sequence','odd_one_out','opposites','remaining_items','target_count','word_order')
     and (mp.profile_id not in ('dev-synthetic-voice-program-v1','ce72c886-3403-45e6-a286-6b6e22ddc303')
       or not exists(select 1 from public.bc_sessions s where s.member_program_id=mp.id and s.is_synthetic)
       or exists(select 1 from public.bc_sessions s where s.member_program_id=mp.id and not s.is_synthetic)
       or exists(select 1 from public.bc_sessions s where s.member_program_id=mp.id and s.completed_at is null and not s.abandoned));

  if source_rows<>840 or bad_rows<>0 or bad_levels<>0 or seed_rows<>14 or bad_seeds<>0
     or unsafe_enrollments<>0
     or fr_digest<>'2c9397e5bc73466b0618ff2c860f1d7d'
     or pt_digest<>'2473b6502a53a14aecde15736cbe82c5' then
    raise exception '0146 source gate failed (rows %, bad %, levels %, seeds %/%, unsafe %, fr %, pt %)',
      source_rows,bad_rows,bad_levels,seed_rows,bad_seeds,unsafe_enrollments,fr_digest,pt_digest;
  end if;
end $$;

insert into public.bc_content_items
  (activity_key,level,language,payload,is_active,content_version,reviewed_at,reviewed_by)
select i.activity_key,i.engine_level,lower(split_part(i.locale,'-',1)),
       jsonb_build_object('editorial_item_id',i.id),true,i.version,now(),
       'owner_authorized_ai_review_no_independent_native_2026-12-11'
  from bc_editorial.voice_practice_items i
 where i.version in ('2026-12-11.2-seven-voice-fr-ai-reviewed','2026-12-11.2-seven-voice-pt-ai-reviewed')
   and not exists(select 1 from public.bc_content_items c where c.payload->>'editorial_item_id'=i.id::text);

do $$
declare new_rows integer; bad_links integer; drift_rows integer;
        bad_totals integer; runtime_rows integer;
begin
  select count(*) into new_rows from public.bc_content_items
   where content_version in ('2026-12-11.2-seven-voice-fr-ai-reviewed','2026-12-11.2-seven-voice-pt-ai-reviewed') and is_active;

  select count(*) into bad_links
    from public.bc_content_items c
    join bc_editorial.voice_practice_items i on i.id::text=c.payload->>'editorial_item_id'
   where c.content_version in ('2026-12-11.2-seven-voice-fr-ai-reviewed','2026-12-11.2-seven-voice-pt-ai-reviewed')
     and (c.activity_key<>i.activity_key or c.level<>i.engine_level
       or c.language<>lower(split_part(i.locale,'-',1)) or not c.is_active
       or c.reviewed_by<>'owner_authorized_ai_review_no_independent_native_2026-12-11');

  select count(*) into drift_rows from public.bc_content_drift
   where activity_key in ('curious_minds','number_sequence','odd_one_out','opposites','remaining_items','target_count','word_order');

  select count(*) into bad_totals from (
    select expected.activity_key,expected.language
      from (select a.activity_key,l.language from
        (values ('curious_minds'),('number_sequence'),('odd_one_out'),('opposites'),('remaining_items'),('target_count'),('word_order')) a(activity_key)
        cross join (values ('fr'),('pt')) l(language)) expected
     where (select count(*) from public.bc_content_items c
             where c.activity_key=expected.activity_key and c.language=expected.language and c.is_active)<>60
  ) x;

  select count(*) into runtime_rows
    from public.bc_content_items c
    join public.bc_activities a on a.key=c.activity_key
    join bc_editorial.voice_practice_items i
      on i.id::text=c.payload->>'editorial_item_id' and i.activity_key=c.activity_key
     and i.version=c.content_version and i.engine_level=c.level
   where c.content_version in ('2026-12-11.2-seven-voice-fr-ai-reviewed','2026-12-11.2-seven-voice-pt-ai-reviewed')
     and c.is_active and a.is_active and a.voice_capable and not a.needs_screen
     and i.delivery_mode='voice' and c.language=lower(split_part(i.locale,'-',1))
     and ((i.scorer_key in ('spoken_count','accepted_phrase','numeric_match') and i.max_points=1)
       or (i.scorer_key='engagement_only' and i.max_points=0));

  if new_rows<>840 or bad_links<>0 or drift_rows<>0 or bad_totals<>0 or runtime_rows<>840 then
    raise exception '0146 release failed (new %, links %, drift %, totals %, runtime %)',
      new_rows,bad_links,drift_rows,bad_totals,runtime_rows;
  end if;
end $$;
