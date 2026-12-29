-- 0160 — align the seven remaining active Spanish Spoken Riddles prompts
-- with the formal, respectful register used by the Spanish launcher.
--
-- Owner-authorized AI linguistic review; this is not independent native-
-- speaker certification. Only prompts change. Scorers, accepted answers,
-- levels, variants, programmes, enrollments and session history are preserved.

begin;

create temp table bc_riddle_es_register_guard_0160 as
select
  (select count(*) from public.bc_programs where is_active) active_programs,
  (select count(*) from public.bc_member_programs where state='active') active_enrollments,
  (select count(*) from public.bc_content_items where is_active) active_pointers,
  (select count(*) from public.bc_content_drift) drift_rows;

create temp table bc_riddle_es_register_rewrites_0160 (
  source_id uuid primary key,
  pointer_id uuid not null unique,
  engine_level smallint not null,
  variant integer not null unique,
  new_prompt text not null
) on commit drop;

with reviewed(variant,new_prompt) as (
 values
  (6,   'Puedo arrugarle la cara sin tocarle, con solo una gota de mi zumo. ¿Qué soy?'),
  (9,   'No cierro nunca, ni siquiera mientras usted duerme. ¿Qué soy?'),
  (11,  'Sé cuándo llega a casa, incluso antes de que la llave toque la puerta, y le doy la bienvenida moviendo la cola. ¿Qué soy?'),
  (51,  'Bajo y subo sin que usted me lo pida. En cada parpadeo cierro y abro la misma ventana. ¿Qué soy?'),
  (201, 'Me desnuda antes de cocinarme. Cuanta más ropa me quita, más lágrimas le saco. ¿Qué soy?'),
  (211, 'Llego después de usted, pero puedo contar por dónde fue antes de que regrese. ¿Qué soy?'),
  (214, 'Entro en casa antes que usted, aunque he viajado en su bolsillo. Doy una vuelta y consigo que la puerta no se mueva. ¿Qué soy?')
), source as (
  select i.id,i.engine_level,i.variant,c.id pointer_id
    from public.bc_content_items c
    join bc_editorial.voice_practice_items i
      on i.id::text=c.payload->>'editorial_item_id'
   where c.is_active
     and c.activity_key='spoken_riddles'
     and i.locale='es-ES'
     and i.version='2026-12-11.3-riddles-es-owner-authorized-ai-level-reviewed'
)
insert into bc_riddle_es_register_rewrites_0160
  (source_id,pointer_id,engine_level,variant,new_prompt)
select s.id,s.pointer_id,s.engine_level,s.variant,r.new_prompt
  from source s join reviewed r using(variant);

do $$
declare
  source_rows integer;
  affected_rows integer;
  bad_contract integer;
  residual_informal integer;
  collisions integer;
  served integer;
  planned_open_sessions integer;
  already_staged integer;
  bank_digest text;
  affected_digest text;
begin
  with source as (
    select i.*,c.id pointer_id
      from public.bc_content_items c
      join bc_editorial.voice_practice_items i
        on i.id::text=c.payload->>'editorial_item_id'
     where c.is_active and c.activity_key='spoken_riddles'
       and i.locale='es-ES'
       and i.version='2026-12-11.3-riddles-es-owner-authorized-ai-level-reviewed'
  )
  select count(*),
         count(*) filter(where delivery_mode<>'voice'
           or engine_level not between 1 and 5
           or scorer_key<>'accepted_phrase' or scorer_version<>2 or max_points<>1),
         md5(string_agg(content_hash,',' order by engine_level,variant))
    into source_rows,bad_contract,bank_digest
    from source;

  select count(*),
         count(*) filter(where new_prompt ~* '(^|[^[:alpha:]])(tú|te|ti|contigo|tu|tus|estás|llegas|pidas|desnudas|quitas|fuiste|regreses)([^[:alpha:]]|$)'
           or new_prompt like '%??%' or new_prompt ~ '[[:space:]]{2,}')
    into affected_rows,residual_informal
    from bc_riddle_es_register_rewrites_0160;

  select md5(string_agg(i.content_hash,',' order by i.engine_level,i.variant))
    into affected_digest
    from bc_riddle_es_register_rewrites_0160 r
    join bc_editorial.voice_practice_items i on i.id=r.source_id;

  select count(*) into collisions
    from bc_riddle_es_register_rewrites_0160 r
    join public.bc_content_items c on c.is_active and c.activity_key='spoken_riddles'
    join bc_editorial.voice_practice_items i
      on i.id::text=c.payload->>'editorial_item_id'
     and i.locale='es-ES' and i.prompt=r.new_prompt and i.id<>r.source_id;

  select count(*) into served
    from public.bc_session_steps s
    join bc_riddle_es_register_rewrites_0160 r on r.pointer_id=s.content_item_id;

  select count(distinct s.id) into planned_open_sessions
    from public.bc_sessions s
    cross join lateral jsonb_array_elements_text(
      coalesce(s.metadata->'voice_content_ids','[]'::jsonb)
    ) planned(content_item_id)
    join bc_riddle_es_register_rewrites_0160 r
      on r.pointer_id::text=planned.content_item_id
   where s.mode='voice' and s.completed_at is null and not s.abandoned
     and s.metadata->>'voice_api'='v1';

  select count(*) into already_staged
    from bc_editorial.voice_practice_items
   where version='2026-12-13.3-riddles-es-formal-register';

  if source_rows<>232 or affected_rows<>7 or bad_contract<>0
     or residual_informal<>0 or collisions<>0 or served<>0
     or planned_open_sessions<>0 or already_staged<>0
     or bank_digest<>'0b4d87a1c117d5eed8a5330d66849197'
     or affected_digest<>'eb649a63aa1a356617f5a65baecdcd99' then
    raise exception '0160 source gate failed (source % affected % contract % residue % collisions % served % open-plans % staged % bank % subset %)',
      source_rows,affected_rows,bad_contract,residual_informal,collisions,
      served,planned_open_sessions,already_staged,bank_digest,affected_digest;
  end if;
end $$;

insert into bc_editorial.voice_practice_seeds
  (version,seed_code,source_tier,category,subtype,source_locale,
   workbook_id,sheet_gid,source_row,source_cells)
select
  '2026-12-13.3-riddles-es-formal-register',
  'spoken_riddles',null,'Thinking','Spanish formal-register prompt refinement','es-ES',
  min(s.workbook_id),min(s.sheet_gid),null,
  jsonb_build_object(
    'source_active_rows',count(*),
    'source_version',min(i.version),
    'review_status','owner_authorized_ai_register_refinement_no_independent_native',
    'review_scope','seven prompt-register corrections only; scorer, accepted answers, levels and variants unchanged',
    'owner_authorized_on','2026-12-13'
  )
  from bc_riddle_es_register_rewrites_0160 r
  join bc_editorial.voice_practice_items i on i.id=r.source_id
  join bc_editorial.voice_practice_seeds s
    on s.version=i.version and s.seed_code=i.seed_code;

insert into bc_editorial.voice_practice_items
  (id,version,seed_code,locale,activity_key,delivery_mode,engine_level,prompt,
   scorer_key,scorer_version,max_points,answer_key,review_status,sheet_gid,
   source_row,variant,derives_from_source_id)
select
  md5('0160|'||i.id::text)::uuid,
  '2026-12-13.3-riddles-es-formal-register',
  i.seed_code,i.locale,i.activity_key,i.delivery_mode,i.engine_level,r.new_prompt,
  i.scorer_key,i.scorer_version,i.max_points,i.answer_key,i.review_status,i.sheet_gid,
  i.source_row,i.variant,i.id::text
  from bc_riddle_es_register_rewrites_0160 r
  join bc_editorial.voice_practice_items i on i.id=r.source_id;

update bc_editorial.voice_practice_items i
   set engine_level=null
  from bc_riddle_es_register_rewrites_0160 r
 where i.id=r.source_id;

update public.bc_content_items c
   set is_active=false
  from bc_riddle_es_register_rewrites_0160 r
 where c.id=r.pointer_id;

insert into public.bc_content_items
  (activity_key,level,language,payload,is_active,content_version,reviewed_at,reviewed_by)
select i.activity_key,i.engine_level,'es',
       jsonb_build_object('editorial_item_id',i.id),true,i.version,now(),
       'owner_authorized_ai_register_refinement_no_independent_native_2026-12-13'
  from bc_editorial.voice_practice_items i
 where i.version='2026-12-13.3-riddles-es-formal-register';

do $$
declare
  new_rows integer;
  new_active integer;
  retired_rows integer;
  old_levelled integer;
  bad_links integer;
  bad_source_copy integer;
  bad_prompts integer;
  bad_distribution integer;
  new_served integer;
  active_pointer_delta integer;
  drift_delta integer;
  programmes_changed integer;
  enrollments_changed integer;
begin
  select count(*) into new_rows from bc_editorial.voice_practice_items
   where version='2026-12-13.3-riddles-es-formal-register';
  select count(*) into new_active from public.bc_content_items
   where content_version='2026-12-13.3-riddles-es-formal-register' and is_active;

  select count(*) into retired_rows
    from bc_riddle_es_register_rewrites_0160 r
    join public.bc_content_items c on c.id=r.pointer_id
   where not c.is_active;
  select count(*) into old_levelled
    from bc_riddle_es_register_rewrites_0160 r
    join bc_editorial.voice_practice_items i on i.id=r.source_id
   where i.engine_level is not null;

  select count(*) filter(where c.activity_key<>n.activity_key
      or c.level<>n.engine_level or c.language<>'es'
      or c.content_version<>n.version
      or c.reviewed_by<>'owner_authorized_ai_register_refinement_no_independent_native_2026-12-13'),
    count(*) filter(where n.scorer_key<>o.scorer_key
      or n.scorer_version<>o.scorer_version or n.max_points<>o.max_points
      or n.answer_key is distinct from o.answer_key
      or n.seed_code<>o.seed_code or n.activity_key<>o.activity_key
      or n.delivery_mode<>o.delivery_mode or n.variant<>o.variant
      or n.engine_level<>r.engine_level or n.prompt<>r.new_prompt)
    into bad_links,bad_source_copy
    from bc_riddle_es_register_rewrites_0160 r
    join bc_editorial.voice_practice_items o on o.id=r.source_id
    join bc_editorial.voice_practice_items n
      on n.derives_from_source_id=o.id::text
     and n.version='2026-12-13.3-riddles-es-formal-register'
    join public.bc_content_items c
      on c.payload->>'editorial_item_id'=n.id::text and c.is_active;

  select count(*) into bad_prompts
    from bc_editorial.voice_practice_items i
   where i.version='2026-12-13.3-riddles-es-formal-register'
     and (i.prompt ~* '(^|[^[:alpha:]])(tú|te|ti|contigo|tu|tus|estás|llegas|pidas|desnudas|quitas|fuiste|regreses)([^[:alpha:]]|$)'
       or i.prompt like '%??%' or i.prompt ~ '[[:space:]]{2,}');

  select count(*) into bad_distribution
    from (
      (select engine_level,count(*) n from bc_riddle_es_register_rewrites_0160 group by engine_level
       except
       select engine_level,count(*) n from bc_editorial.voice_practice_items
        where version='2026-12-13.3-riddles-es-formal-register' group by engine_level)
      union all
      (select engine_level,count(*) n from bc_editorial.voice_practice_items
        where version='2026-12-13.3-riddles-es-formal-register' group by engine_level
       except
       select engine_level,count(*) n from bc_riddle_es_register_rewrites_0160 group by engine_level)
    ) mismatch;

  select count(*) into new_served
    from public.bc_session_steps s
    join public.bc_content_items c on c.id=s.content_item_id
   where c.content_version='2026-12-13.3-riddles-es-formal-register';

  select (select count(*) from public.bc_content_items where is_active)-g.active_pointers,
         (select count(*) from public.bc_content_drift)-g.drift_rows,
         (select count(*) from public.bc_programs where is_active)-g.active_programs,
         (select count(*) from public.bc_member_programs where state='active')-g.active_enrollments
    into active_pointer_delta,drift_delta,programmes_changed,enrollments_changed
    from bc_riddle_es_register_guard_0160 g;

  if new_rows<>7 or new_active<>7 or retired_rows<>7 or old_levelled<>0
     or bad_links<>0 or bad_source_copy<>0 or bad_prompts<>0
     or bad_distribution<>0 or new_served<>0
     or active_pointer_delta<>0 or drift_delta<>0
     or programmes_changed<>0 or enrollments_changed<>0 then
    raise exception '0160 postcheck failed (rows % active % retired % old-level % links % copy % prompts % distribution % served % pointer-delta % drift-delta % programmes % enrollments %)',
      new_rows,new_active,retired_rows,old_levelled,bad_links,bad_source_copy,
      bad_prompts,bad_distribution,new_served,active_pointer_delta,drift_delta,
      programmes_changed,enrollments_changed;
  end if;
end $$;

commit;

-- Rollback (manual, reviewed): first refuse if any successor pointer has been
-- served or appears in an open voice plan. Reactivate the seven exact
-- predecessor pointers and levels, retire/unlevel the seven successors, and
-- remove their seed row. Never rewrite session history.
