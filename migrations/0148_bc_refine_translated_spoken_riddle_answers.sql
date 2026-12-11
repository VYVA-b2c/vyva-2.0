-- 0148 — replace only the translated Spoken Riddles whose exact-match answer
-- variants were too narrow for normal speech recognition output.
--
-- This is deliberately not a difficulty review. The 362 replacement rows keep
-- the same prompt, activity, locale and level as the rows they replace. Their
-- private answer lists add 828 conservative recognition forms. The remaining
-- 566 translated riddles are unchanged. No programme or enrollment is changed.
-- No independent native-speaker certification is claimed.

do $$
declare
  source_rows integer; bad_rows integer; seed_rows integer; bad_seeds integer;
  mapped_rows integer; active_old integer; existing_new integer;
  unsafe_enrollments integer;
  de_digest text; es_digest text; fr_digest text; pt_digest text;
begin
  select count(*),count(*) filter(where
    (version='2026-12-11.2-riddles-de-ai-answer-refined-levels-unreviewed' and locale<>'de-DE') or
    (version='2026-12-11.2-riddles-es-ai-answer-refined-levels-unreviewed' and locale<>'es-ES') or
    (version='2026-12-11.2-riddles-fr-ai-answer-refined-levels-unreviewed' and locale<>'fr-FR') or
    (version='2026-12-11.2-riddles-pt-ai-answer-refined-levels-unreviewed' and locale<>'pt-PT') or
    seed_code<>'spoken_riddles' or activity_key<>'spoken_riddles' or
    delivery_mode<>'voice' or engine_level not between 1 and 5 or
    review_status<>'editorial_prototype' or scorer_key<>'accepted_phrase' or
    scorer_version<>2 or max_points<>1)
    into source_rows,bad_rows
    from bc_editorial.voice_practice_items
   where version in (
     '2026-12-11.2-riddles-de-ai-answer-refined-levels-unreviewed',
     '2026-12-11.2-riddles-es-ai-answer-refined-levels-unreviewed',
     '2026-12-11.2-riddles-fr-ai-answer-refined-levels-unreviewed',
     '2026-12-11.2-riddles-pt-ai-answer-refined-levels-unreviewed');

  select count(*),count(*) filter(where
      seed_code<>'spoken_riddles'
      or subtype<>'Owner-authorized AI answer-variant refinement'
      or source_cells->>'review_status'<>'owner_authorized_ai_answer_refinement_no_independent_native'
      or source_cells->>'difficulty_status'<>'levels unchanged and still unreviewed'
      or coalesce((source_cells->>'affected_rows')::integer,0)<=0
      or coalesce((source_cells->>'recognition_variants_added')::integer,0)<=0)
    into seed_rows,bad_seeds
    from bc_editorial.voice_practice_seeds
   where version in (
     '2026-12-11.2-riddles-de-ai-answer-refined-levels-unreviewed',
     '2026-12-11.2-riddles-es-ai-answer-refined-levels-unreviewed',
     '2026-12-11.2-riddles-fr-ai-answer-refined-levels-unreviewed',
     '2026-12-11.2-riddles-pt-ai-answer-refined-levels-unreviewed');

  select md5(string_agg(content_hash,',' order by activity_key,engine_level,variant)) into de_digest
    from bc_editorial.voice_practice_items where version='2026-12-11.2-riddles-de-ai-answer-refined-levels-unreviewed';
  select md5(string_agg(content_hash,',' order by activity_key,engine_level,variant)) into es_digest
    from bc_editorial.voice_practice_items where version='2026-12-11.2-riddles-es-ai-answer-refined-levels-unreviewed';
  select md5(string_agg(content_hash,',' order by activity_key,engine_level,variant)) into fr_digest
    from bc_editorial.voice_practice_items where version='2026-12-11.2-riddles-fr-ai-answer-refined-levels-unreviewed';
  select md5(string_agg(content_hash,',' order by activity_key,engine_level,variant)) into pt_digest
    from bc_editorial.voice_practice_items where version='2026-12-11.2-riddles-pt-ai-answer-refined-levels-unreviewed';

  with refined as (
    select n.id new_id,o.id old_id,n.engine_level new_level,o.engine_level old_level
      from bc_editorial.voice_practice_items n
      join bc_editorial.voice_practice_items o
        on o.locale=n.locale and o.activity_key=n.activity_key
       and o.derives_from_source_id=n.derives_from_source_id
       and o.version like '2026-12-10.1-riddles-%-unreviewed-levels'
     where n.version like '2026-12-11.2-riddles-%-ai-answer-refined-levels-unreviewed'
  )
  select count(*) filter(where old_level=new_level),
         count(*) filter(where old_pointer.is_active),
         count(new_pointer.id)
    into mapped_rows,active_old,existing_new
    from refined r
    left join public.bc_content_items old_pointer on old_pointer.payload->>'editorial_item_id'=r.old_id::text
    left join public.bc_content_items new_pointer on new_pointer.payload->>'editorial_item_id'=r.new_id::text;

  select count(distinct mp.id) into unsafe_enrollments
    from public.bc_programs p
    join public.bc_member_programs mp on mp.program_key=p.key
    cross join lateral jsonb_array_elements(p.slots) slot
   where p.is_active and mp.state='active'
     and slot->>'activityKey'='spoken_riddles'
     and (mp.profile_id not in ('dev-synthetic-voice-program-v1','ce72c886-3403-45e6-a286-6b6e22ddc303')
       or not exists(select 1 from public.bc_sessions s where s.member_program_id=mp.id and s.is_synthetic)
       or exists(select 1 from public.bc_sessions s where s.member_program_id=mp.id and not s.is_synthetic)
       or exists(select 1 from public.bc_sessions s where s.member_program_id=mp.id and s.completed_at is null and not s.abandoned));

  if source_rows<>362 or bad_rows<>0 or seed_rows<>4 or bad_seeds<>0
     or mapped_rows<>362 or active_old<>362 or existing_new<>0
     or unsafe_enrollments<>0
     or de_digest<>'b85f9383b5b9e94d5925e6f6a7a42155'
     or es_digest<>'2d6614653200684261a48c31d9f64fe2'
     or fr_digest<>'eea67b8019a6afb63105480eb08588b9'
     or pt_digest<>'214cb850a1ce7309ff207eda52c41f7e' then
    raise exception '0148 source gate failed (rows %/% seeds %/% mapped % active-old % existing-new % unsafe % de % es % fr % pt %)',
      source_rows,bad_rows,seed_rows,bad_seeds,mapped_rows,active_old,existing_new,
      unsafe_enrollments,de_digest,es_digest,fr_digest,pt_digest;
  end if;
end $$;

-- Keep the old editorial rows for history, but stop serving exactly the rows
-- whose replacement exists. The transaction rolls this back if any later
-- assertion fails.
with refined as (
  select o.id old_id
    from bc_editorial.voice_practice_items n
    join bc_editorial.voice_practice_items o
      on o.locale=n.locale and o.activity_key=n.activity_key
     and o.derives_from_source_id=n.derives_from_source_id
     and o.version like '2026-12-10.1-riddles-%-unreviewed-levels'
   where n.version like '2026-12-11.2-riddles-%-ai-answer-refined-levels-unreviewed'
)
update public.bc_content_items c
   set is_active=false
  from refined r
 where c.payload->>'editorial_item_id'=r.old_id::text
   and c.is_active;

insert into public.bc_content_items
  (activity_key,level,language,payload,is_active,content_version,reviewed_at,reviewed_by)
select i.activity_key,i.engine_level,lower(split_part(i.locale,'-',1)),
       jsonb_build_object('editorial_item_id',i.id),true,i.version,now(),
       'owner_authorized_ai_answer_refinement_levels_unreviewed_2026-12-11'
  from bc_editorial.voice_practice_items i
 where i.version like '2026-12-11.2-riddles-%-ai-answer-refined-levels-unreviewed'
   and not exists(select 1 from public.bc_content_items c where c.payload->>'editorial_item_id'=i.id::text);

do $$
declare
  new_active integer; replaced_inactive integer; bad_links integer;
  bad_locale_totals integer; total_active integer; drift_rows integer;
  runtime_rows integer; unknown_zero integer; level_changes integer;
begin
  select count(*) into new_active from public.bc_content_items
   where content_version like '2026-12-11.2-riddles-%-ai-answer-refined-levels-unreviewed'
     and is_active;

  with refined as (
    select n.id new_id,o.id old_id,n.engine_level new_level,o.engine_level old_level
      from bc_editorial.voice_practice_items n
      join bc_editorial.voice_practice_items o
        on o.locale=n.locale and o.activity_key=n.activity_key
       and o.derives_from_source_id=n.derives_from_source_id
       and o.version like '2026-12-10.1-riddles-%-unreviewed-levels'
     where n.version like '2026-12-11.2-riddles-%-ai-answer-refined-levels-unreviewed'
  )
  select count(*) filter(where old_pointer.id is not null and not old_pointer.is_active),
         count(*) filter(where new_level<>old_level)
    into replaced_inactive,level_changes
    from refined r
    left join public.bc_content_items old_pointer on old_pointer.payload->>'editorial_item_id'=r.old_id::text;

  select count(*) into bad_links
    from public.bc_content_items c
    join bc_editorial.voice_practice_items i on i.id::text=c.payload->>'editorial_item_id'
   where c.content_version like '2026-12-11.2-riddles-%-ai-answer-refined-levels-unreviewed'
     and (c.activity_key<>i.activity_key or c.level<>i.engine_level
       or c.language<>lower(split_part(i.locale,'-',1)) or not c.is_active
       or c.reviewed_by<>'owner_authorized_ai_answer_refinement_levels_unreviewed_2026-12-11');

  select count(*) into bad_locale_totals from (values ('de'),('es'),('fr'),('pt')) expected(language)
   where (select count(*) from public.bc_content_items c
           where c.activity_key='spoken_riddles' and c.language=expected.language and c.is_active)<>232;

  select count(*) into total_active from public.bc_content_items
   where activity_key='spoken_riddles' and is_active;

  select count(*) into drift_rows from public.bc_content_drift
   where activity_key='spoken_riddles';

  select count(*) into runtime_rows
    from public.bc_content_items c
    join public.bc_activities a on a.key=c.activity_key
    join bc_editorial.voice_practice_items i
      on i.id::text=c.payload->>'editorial_item_id' and i.activity_key=c.activity_key
     and i.version=c.content_version and i.engine_level=c.level
   where c.content_version like '2026-12-11.2-riddles-%-ai-answer-refined-levels-unreviewed'
     and c.is_active and a.is_active and a.voice_capable and not a.needs_screen
     and a.scoring_type='accepted_phrase' and i.delivery_mode='voice'
     and c.language=lower(split_part(i.locale,'-',1))
     and i.scorer_key='accepted_phrase' and i.scorer_version=2 and i.max_points=1;

  select count(*) into unknown_zero
    from bc_editorial.voice_practice_items i
   where i.version like '2026-12-11.2-riddles-%-ai-answer-refined-levels-unreviewed'
     and bc_editorial.voice_rehearsal_score(i.id,'__vyva_unrecognised__')=0;

  if new_active<>362 or replaced_inactive<>362 or level_changes<>0
     or bad_links<>0 or bad_locale_totals<>0 or total_active<>1160
     or drift_rows<>0 or runtime_rows<>362 or unknown_zero<>362 then
    raise exception '0148 release failed (new % old-off % level-changes % links % locale-totals % total % drift % runtime % unknown-zero %)',
      new_active,replaced_inactive,level_changes,bad_links,bad_locale_totals,
      total_active,drift_rows,runtime_rows,unknown_zero;
  end if;
end $$;

