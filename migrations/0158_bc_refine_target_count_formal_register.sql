-- 0158 — align German, French and European Portuguese Target Counting with
-- the formal register already used by their launcher and Reverse Digits.
--
-- This is a versioned prompt-only refinement. The scorer, answer-bearing
-- private data, level and variant are copied from the exact active source row.
-- No programme, enrollment, activity or session is changed.

begin;

create temp table bc_target_count_register_guard_0158 as
select
  (select count(*) from public.bc_programs where is_active) active_programs,
  (select count(*) from public.bc_member_programs where state='active') active_enrollments;

do $$
declare
  source_rows integer;
  bad_locale_totals integer;
  bad_contract integer;
  bad_prompts integer;
  served integer;
  planned_open_sessions integer;
  already_staged integer;
  de_digest text;
  fr_digest text;
  pt_digest text;
begin
  with source as (
    select i.*
      from public.bc_content_items c
      join bc_editorial.voice_practice_items i
        on i.id::text=c.payload->>'editorial_item_id'
     where c.is_active
       and c.activity_key='target_count'
       and i.locale in ('de-DE','fr-FR','pt-PT')
       and i.version in (
         '2026-12-11.2-seven-voice-de-ai-reviewed',
         '2026-12-11.2-seven-voice-fr-ai-reviewed',
         '2026-12-11.2-seven-voice-pt-ai-reviewed'
       )
  )
  select count(*),
         count(*) filter(where delivery_mode<>'voice'
           or engine_level not between 1 and 5
           or scorer_key<>'spoken_count' or scorer_version<>2 or max_points<>1),
         count(*) filter(where
           (locale='de-DE' and prompt not like 'Höre zu und zähle,%') or
           (locale='fr-FR' and prompt not like 'Écoute et compte%') or
           (locale='pt-PT' and prompt not like 'Ouve e conta%'))
    into source_rows,bad_contract,bad_prompts
    from source;

  with source as (
    select i.locale,i.engine_level
      from public.bc_content_items c
      join bc_editorial.voice_practice_items i
        on i.id::text=c.payload->>'editorial_item_id'
     where c.is_active and c.activity_key='target_count'
       and i.locale in ('de-DE','fr-FR','pt-PT')
  )
  select count(*) into bad_locale_totals
    from (values ('de-DE'),('fr-FR'),('pt-PT')) expected(locale)
   where (select count(*) from source s where s.locale=expected.locale)<>60
      or exists (
        select 1 from (values (1),(2),(3),(4),(5)) level(engine_level)
         where (select count(*) from source s
                 where s.locale=expected.locale and s.engine_level=level.engine_level)<>12
      );

  select count(*) into served
    from public.bc_session_steps s
    join public.bc_content_items c on c.id=s.content_item_id
    join bc_editorial.voice_practice_items i
      on i.id::text=c.payload->>'editorial_item_id'
   where i.activity_key='target_count'
     and i.locale in ('de-DE','fr-FR','pt-PT');

  -- Voice sessions persist the entire ordered plan before materialising step
  -- rows. Refuse to retire a pointer that an open session will need later.
  select count(*) into planned_open_sessions
    from public.bc_sessions s
   where s.mode='voice'
     and s.completed_at is null
     and not s.abandoned
     and s.metadata->>'voice_api'='v1'
     and exists (
       select 1
         from jsonb_array_elements_text(
           coalesce(s.metadata->'voice_content_ids','[]'::jsonb)
         ) planned(content_item_id)
         join public.bc_content_items c
           on c.id::text=planned.content_item_id
         join bc_editorial.voice_practice_items i
           on i.id::text=c.payload->>'editorial_item_id'
        where c.is_active
          and c.activity_key='target_count'
          and i.locale in ('de-DE','fr-FR','pt-PT')
          and i.version in (
            '2026-12-11.2-seven-voice-de-ai-reviewed',
            '2026-12-11.2-seven-voice-fr-ai-reviewed',
            '2026-12-11.2-seven-voice-pt-ai-reviewed'
          )
     );

  select count(*) into already_staged
    from bc_editorial.voice_practice_items
   where version like '2026-12-13.1-target-count-%-formal-register';

  select md5(string_agg(i.content_hash,',' order by i.engine_level,i.variant))
    into de_digest
    from public.bc_content_items c
    join bc_editorial.voice_practice_items i on i.id::text=c.payload->>'editorial_item_id'
   where c.is_active and c.activity_key='target_count' and i.locale='de-DE';
  select md5(string_agg(i.content_hash,',' order by i.engine_level,i.variant))
    into fr_digest
    from public.bc_content_items c
    join bc_editorial.voice_practice_items i on i.id::text=c.payload->>'editorial_item_id'
   where c.is_active and c.activity_key='target_count' and i.locale='fr-FR';
  select md5(string_agg(i.content_hash,',' order by i.engine_level,i.variant))
    into pt_digest
    from public.bc_content_items c
    join bc_editorial.voice_practice_items i on i.id::text=c.payload->>'editorial_item_id'
   where c.is_active and c.activity_key='target_count' and i.locale='pt-PT';

  if source_rows<>180 or bad_locale_totals<>0 or bad_contract<>0 or bad_prompts<>0
     or served<>0 or planned_open_sessions<>0 or already_staged<>0
     or de_digest<>'aee10cbc47984d4597cffb0811601073'
     or fr_digest<>'4d896acb6772b1531585f527dbf5214f'
     or pt_digest<>'c0d950256e4304191b08d32054b513e5' then
    raise exception '0158 source gate failed (rows % locale % contract % prompts % served % open-plans % staged % de % fr % pt %)',
      source_rows,bad_locale_totals,bad_contract,bad_prompts,served,planned_open_sessions,already_staged,
      de_digest,fr_digest,pt_digest;
  end if;
end $$;

insert into bc_editorial.voice_practice_seeds
  (version,seed_code,source_tier,category,subtype,source_locale,
   workbook_id,sheet_gid,source_row,source_cells)
select
  '2026-12-13.1-target-count-' || lower(split_part(i.locale,'-',1)) || '-formal-register',
  'target_count',null,'Focus','Formal-register prompt refinement',i.locale,
  min(s.workbook_id),min(s.sheet_gid),null,
  jsonb_build_object(
    'source_active_rows',count(*),
    'source_version',min(i.version),
    'review_status','owner_authorized_ai_register_refinement_no_independent_native',
    'review_scope','instruction prefix only; scorer, answers, levels and variants unchanged',
    'owner_authorized_on','2026-12-13')
  from public.bc_content_items c
  join bc_editorial.voice_practice_items i
    on i.id::text=c.payload->>'editorial_item_id'
  join bc_editorial.voice_practice_seeds s
    on s.version=i.version and s.seed_code=i.seed_code
 where c.is_active and c.activity_key='target_count'
   and i.locale in ('de-DE','fr-FR','pt-PT')
 group by i.locale;

with source as (
  select i.*,
         md5('0158|' || i.id::text)::uuid new_id,
         '2026-12-13.1-target-count-' || lower(split_part(i.locale,'-',1)) || '-formal-register' new_version,
         case i.locale
           when 'de-DE' then regexp_replace(i.prompt,'^Höre zu und zähle,','Hören Sie zu und zählen Sie,')
           when 'fr-FR' then regexp_replace(i.prompt,'^Écoute et compte','Écoutez et comptez')
           when 'pt-PT' then regexp_replace(i.prompt,'^Ouve e conta','Ouça e conte')
         end new_prompt
    from public.bc_content_items c
    join bc_editorial.voice_practice_items i
      on i.id::text=c.payload->>'editorial_item_id'
   where c.is_active and c.activity_key='target_count'
     and i.locale in ('de-DE','fr-FR','pt-PT')
)
insert into bc_editorial.voice_practice_items
  (id,version,seed_code,locale,activity_key,delivery_mode,engine_level,prompt,
   scorer_key,scorer_version,max_points,answer_key,review_status,sheet_gid,
   source_row,variant,derives_from_source_id)
select new_id,new_version,seed_code,locale,activity_key,delivery_mode,engine_level,new_prompt,
       scorer_key,scorer_version,max_points,answer_key,review_status,sheet_gid,
       source_row,variant,coalesce(derives_from_source_id,id::text)
  from source;

with retired as (
  select i.id
    from public.bc_content_items c
    join bc_editorial.voice_practice_items i
      on i.id::text=c.payload->>'editorial_item_id'
   where c.is_active and c.activity_key='target_count'
     and i.locale in ('de-DE','fr-FR','pt-PT')
     and i.version not like '2026-12-13.1-target-count-%-formal-register'
)
update bc_editorial.voice_practice_items i set engine_level=null
  from retired r where i.id=r.id;

with retired as (
  select c.id
    from public.bc_content_items c
    join bc_editorial.voice_practice_items i
      on i.id::text=c.payload->>'editorial_item_id'
   where c.is_active and c.activity_key='target_count'
     and i.locale in ('de-DE','fr-FR','pt-PT')
     and i.version not like '2026-12-13.1-target-count-%-formal-register'
)
update public.bc_content_items c set is_active=false
  from retired r where c.id=r.id;

insert into public.bc_content_items
  (activity_key,level,language,payload,is_active,content_version,reviewed_at,reviewed_by)
select i.activity_key,i.engine_level,lower(split_part(i.locale,'-',1)),
       jsonb_build_object('editorial_item_id',i.id),true,i.version,now(),
       'owner_authorized_ai_register_refinement_no_independent_native_2026-12-13'
  from bc_editorial.voice_practice_items i
 where i.version like '2026-12-13.1-target-count-%-formal-register';

do $$
declare
  new_rows integer;
  new_active integer;
  retired_rows integer;
  old_levelled integer;
  bad_links integer;
  bad_contract integer;
  bad_prompts integer;
  bad_distribution integer;
  served integer;
  drift_rows integer;
  programmes_changed integer;
  enrollments_changed integer;
  de_digest text;
  fr_digest text;
  pt_digest text;
begin
  select count(*) into new_rows from bc_editorial.voice_practice_items
   where version like '2026-12-13.1-target-count-%-formal-register';
  select count(*) into new_active from public.bc_content_items
   where content_version like '2026-12-13.1-target-count-%-formal-register' and is_active;
  select count(*) into retired_rows
    from public.bc_content_items c
    join bc_editorial.voice_practice_items i on i.id::text=c.payload->>'editorial_item_id'
   where not c.is_active and c.activity_key='target_count'
     and i.locale in ('de-DE','fr-FR','pt-PT') and i.engine_level is null
     and c.content_version in (
       '2026-12-11.2-seven-voice-de-ai-reviewed',
       '2026-12-11.2-seven-voice-fr-ai-reviewed',
       '2026-12-11.2-seven-voice-pt-ai-reviewed'
     );
  select count(*) into old_levelled
    from public.bc_content_items c
    join bc_editorial.voice_practice_items i on i.id::text=c.payload->>'editorial_item_id'
   where c.activity_key='target_count' and i.locale in ('de-DE','fr-FR','pt-PT')
     and i.version in (
       '2026-12-11.2-seven-voice-de-ai-reviewed',
       '2026-12-11.2-seven-voice-fr-ai-reviewed',
       '2026-12-11.2-seven-voice-pt-ai-reviewed'
     )
     and i.engine_level is not null;

  select count(*) filter(where c.activity_key<>i.activity_key or c.level<>i.engine_level
      or c.language<>lower(split_part(i.locale,'-',1)) or c.content_version<>i.version
      or c.reviewed_by<>'owner_authorized_ai_register_refinement_no_independent_native_2026-12-13'),
    count(*) filter(where i.scorer_key<>'spoken_count'
      or i.scorer_version<>2 or i.max_points<>1 or i.delivery_mode<>'voice'),
    count(*) filter(where
      (i.locale='de-DE' and i.prompt not like 'Hören Sie zu und zählen Sie,%') or
      (i.locale='fr-FR' and i.prompt not like 'Écoutez et comptez%') or
      (i.locale='pt-PT' and i.prompt not like 'Ouça e conte%'))
    into bad_links,bad_contract,bad_prompts
    from public.bc_content_items c
    join bc_editorial.voice_practice_items i on i.id::text=c.payload->>'editorial_item_id'
   where c.is_active and c.activity_key='target_count'
     and i.locale in ('de-DE','fr-FR','pt-PT')
     and i.version like '2026-12-13.1-target-count-%-formal-register';

  select count(*) into bad_distribution from (
    select i.locale,i.engine_level,count(*) n
      from public.bc_content_items c
      join bc_editorial.voice_practice_items i on i.id::text=c.payload->>'editorial_item_id'
     where c.is_active and c.activity_key='target_count'
       and i.locale in ('de-DE','fr-FR','pt-PT')
     group by i.locale,i.engine_level
  ) x where n<>12;

  select md5(string_agg(i.content_hash,',' order by i.engine_level,i.variant))
    into de_digest from bc_editorial.voice_practice_items i
   where i.version='2026-12-13.1-target-count-de-formal-register';
  select md5(string_agg(i.content_hash,',' order by i.engine_level,i.variant))
    into fr_digest from bc_editorial.voice_practice_items i
   where i.version='2026-12-13.1-target-count-fr-formal-register';
  select md5(string_agg(i.content_hash,',' order by i.engine_level,i.variant))
    into pt_digest from bc_editorial.voice_practice_items i
   where i.version='2026-12-13.1-target-count-pt-formal-register';

  select count(*) into served
    from public.bc_session_steps s
    join public.bc_content_items c on c.id=s.content_item_id
   where c.content_version like '2026-12-13.1-target-count-%-formal-register';
  select count(*) into drift_rows from public.bc_content_drift where activity_key='target_count';
  select count(*) into programmes_changed from bc_target_count_register_guard_0158 g
   where g.active_programs<>(select count(*) from public.bc_programs where is_active);
  select count(*) into enrollments_changed from bc_target_count_register_guard_0158 g
   where g.active_enrollments<>(select count(*) from public.bc_member_programs where state='active');

  if new_rows<>180 or new_active<>180 or retired_rows<>180 or old_levelled<>0
     or bad_links<>0 or bad_contract<>0 or bad_prompts<>0 or bad_distribution<>0
     or served<>0 or drift_rows<>0 or programmes_changed<>0 or enrollments_changed<>0
     or de_digest<>'c49453fcd1a948ad4f7c734fb134202e'
     or fr_digest<>'768046d7c520d956427f032f90ace1b8'
     or pt_digest<>'b507a4a0b058a5afd355d61f175e35e1' then
    raise exception '0158 release failed (new % active % retired % old-levelled % links % contract % prompts % levels % served % drift % programmes % enrollments % de % fr % pt %)',
      new_rows,new_active,retired_rows,old_levelled,bad_links,bad_contract,bad_prompts,
      bad_distribution,served,drift_rows,programmes_changed,enrollments_changed,
      de_digest,fr_digest,pt_digest;
  end if;
end $$;

commit;

-- Rollback (manual, before any real user is served): deactivate the three
-- 2026-12-13.1 pointer sets, reactivate the exact retired pointer rows, and
-- restore their editorial engine_level from bc_content_items.level. Do not
-- delete either version; session history must keep resolving by pointer id.
