-- 0147 — release the owner-authorized, AI-reviewed German, Spanish, French
-- and European Portuguese Instruction Following banks. No independent
-- native-speaker certification is claimed. Prompts and scoring keys stay private.

do $$
declare source_rows integer; bad_rows integer; bad_levels integer;
        seed_rows integer; bad_seeds integer; unsafe_enrollments integer;
        de_digest text; es_digest text; fr_digest text; pt_digest text;
begin
  select count(*),count(*) filter(where
    (version='2026-12-11.1-instruction-follow-de-ai-reviewed' and locale<>'de-DE') or
    (version='2026-12-11.1-instruction-follow-es-ai-reviewed' and locale<>'es-ES') or
    (version='2026-12-11.1-instruction-follow-fr-ai-reviewed' and locale<>'fr-FR') or
    (version='2026-12-11.1-instruction-follow-pt-ai-reviewed' and locale<>'pt-PT') or
    seed_code<>'instruction_follow' or activity_key<>'instruction_follow' or
    delivery_mode<>'voice' or engine_level not between 1 and 5 or
    review_status<>'editorial_prototype' or scorer_key<>'accepted_phrase' or
    scorer_version<>2 or max_points<>1)
    into source_rows,bad_rows
    from bc_editorial.voice_practice_items
   where version in (
     '2026-12-11.1-instruction-follow-de-ai-reviewed',
     '2026-12-11.1-instruction-follow-es-ai-reviewed',
     '2026-12-11.1-instruction-follow-fr-ai-reviewed',
     '2026-12-11.1-instruction-follow-pt-ai-reviewed');

  select count(*) into bad_levels from (
    select version,engine_level,count(*) n
      from bc_editorial.voice_practice_items
     where version in (
       '2026-12-11.1-instruction-follow-de-ai-reviewed',
       '2026-12-11.1-instruction-follow-es-ai-reviewed',
       '2026-12-11.1-instruction-follow-fr-ai-reviewed',
       '2026-12-11.1-instruction-follow-pt-ai-reviewed')
     group by 1,2
  ) x where n<>12;

  select count(*),count(*) filter(where subtype<>'Owner-authorized AI review'
      or source_cells->>'review_status'<>'owner_authorized_ai_review_no_independent_native'
      or source_cells->>'source_version'<>'2026-12-10.2-instruction-broad-en')
    into seed_rows,bad_seeds
    from bc_editorial.voice_practice_seeds
   where version in (
     '2026-12-11.1-instruction-follow-de-ai-reviewed',
     '2026-12-11.1-instruction-follow-es-ai-reviewed',
     '2026-12-11.1-instruction-follow-fr-ai-reviewed',
     '2026-12-11.1-instruction-follow-pt-ai-reviewed');

  select md5(string_agg(content_hash,',' order by activity_key,engine_level,variant)) into de_digest
    from bc_editorial.voice_practice_items where version='2026-12-11.1-instruction-follow-de-ai-reviewed';
  select md5(string_agg(content_hash,',' order by activity_key,engine_level,variant)) into es_digest
    from bc_editorial.voice_practice_items where version='2026-12-11.1-instruction-follow-es-ai-reviewed';
  select md5(string_agg(content_hash,',' order by activity_key,engine_level,variant)) into fr_digest
    from bc_editorial.voice_practice_items where version='2026-12-11.1-instruction-follow-fr-ai-reviewed';
  select md5(string_agg(content_hash,',' order by activity_key,engine_level,variant)) into pt_digest
    from bc_editorial.voice_practice_items where version='2026-12-11.1-instruction-follow-pt-ai-reviewed';

  select count(distinct mp.id) into unsafe_enrollments
    from public.bc_programs p
    join public.bc_member_programs mp on mp.program_key=p.key
    cross join lateral jsonb_array_elements(p.slots) slot
   where p.is_active and mp.state='active'
     and slot->>'activityKey'='instruction_follow'
     and (mp.profile_id not in ('dev-synthetic-voice-program-v1','ce72c886-3403-45e6-a286-6b6e22ddc303')
       or not exists(select 1 from public.bc_sessions s where s.member_program_id=mp.id and s.is_synthetic)
       or exists(select 1 from public.bc_sessions s where s.member_program_id=mp.id and not s.is_synthetic)
       or exists(select 1 from public.bc_sessions s where s.member_program_id=mp.id and s.completed_at is null and not s.abandoned));

  if source_rows<>240 or bad_rows<>0 or bad_levels<>0 or seed_rows<>4 or bad_seeds<>0
     or unsafe_enrollments<>0
     or de_digest<>'2872f1906c72759c5a05e1265ba8dfb5'
     or es_digest<>'69d57ee0f4b17795cb05f665cc7216fc'
     or fr_digest<>'489c8eb02f341649fae0ea97e851fdf7'
     or pt_digest<>'9649b7c0286fbfd3f2f17557345d2c10' then
    raise exception '0147 source gate failed (rows %, bad %, levels %, seeds %/%, unsafe %, de %, es %, fr %, pt %)',
      source_rows,bad_rows,bad_levels,seed_rows,bad_seeds,unsafe_enrollments,
      de_digest,es_digest,fr_digest,pt_digest;
  end if;
end $$;

insert into public.bc_content_items
  (activity_key,level,language,payload,is_active,content_version,reviewed_at,reviewed_by)
select i.activity_key,i.engine_level,lower(split_part(i.locale,'-',1)),
       jsonb_build_object('editorial_item_id',i.id),true,i.version,now(),
       'owner_authorized_ai_review_no_independent_native_2026-12-11'
  from bc_editorial.voice_practice_items i
 where i.version in (
   '2026-12-11.1-instruction-follow-de-ai-reviewed',
   '2026-12-11.1-instruction-follow-es-ai-reviewed',
   '2026-12-11.1-instruction-follow-fr-ai-reviewed',
   '2026-12-11.1-instruction-follow-pt-ai-reviewed')
   and not exists(select 1 from public.bc_content_items c where c.payload->>'editorial_item_id'=i.id::text);

do $$
declare new_rows integer; bad_links integer; drift_rows integer;
        bad_totals integer; runtime_rows integer;
begin
  select count(*) into new_rows from public.bc_content_items
   where content_version in (
     '2026-12-11.1-instruction-follow-de-ai-reviewed',
     '2026-12-11.1-instruction-follow-es-ai-reviewed',
     '2026-12-11.1-instruction-follow-fr-ai-reviewed',
     '2026-12-11.1-instruction-follow-pt-ai-reviewed') and is_active;

  select count(*) into bad_links
    from public.bc_content_items c
    join bc_editorial.voice_practice_items i on i.id::text=c.payload->>'editorial_item_id'
   where c.content_version in (
     '2026-12-11.1-instruction-follow-de-ai-reviewed',
     '2026-12-11.1-instruction-follow-es-ai-reviewed',
     '2026-12-11.1-instruction-follow-fr-ai-reviewed',
     '2026-12-11.1-instruction-follow-pt-ai-reviewed')
     and (c.activity_key<>i.activity_key or c.level<>i.engine_level
       or c.language<>lower(split_part(i.locale,'-',1)) or not c.is_active
       or c.reviewed_by<>'owner_authorized_ai_review_no_independent_native_2026-12-11');

  select count(*) into drift_rows from public.bc_content_drift
   where activity_key='instruction_follow';

  select count(*) into bad_totals from (values ('de'),('es'),('fr'),('pt')) expected(language)
   where (select count(*) from public.bc_content_items c
           where c.activity_key='instruction_follow'
             and c.language=expected.language and c.is_active)<>60;

  select count(*) into runtime_rows
    from public.bc_content_items c
    join public.bc_activities a on a.key=c.activity_key
    join bc_editorial.voice_practice_items i
      on i.id::text=c.payload->>'editorial_item_id' and i.activity_key=c.activity_key
     and i.version=c.content_version and i.engine_level=c.level
   where c.content_version in (
     '2026-12-11.1-instruction-follow-de-ai-reviewed',
     '2026-12-11.1-instruction-follow-es-ai-reviewed',
     '2026-12-11.1-instruction-follow-fr-ai-reviewed',
     '2026-12-11.1-instruction-follow-pt-ai-reviewed')
     and c.is_active and a.is_active and a.voice_capable and not a.needs_screen
     and a.scoring_type='accepted_phrase' and i.delivery_mode='voice'
     and c.language=lower(split_part(i.locale,'-',1))
     and i.scorer_key='accepted_phrase' and i.scorer_version=2 and i.max_points=1;

  if new_rows<>240 or bad_links<>0 or drift_rows<>0 or bad_totals<>0 or runtime_rows<>240 then
    raise exception '0147 release failed (new %, links %, drift %, totals %, runtime %)',
      new_rows,bad_links,drift_rows,bad_totals,runtime_rows;
  end if;
end $$;
