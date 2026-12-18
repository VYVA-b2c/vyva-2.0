-- Apply after the visual cue client is live. Keep IDs and member history.
do $release$
declare audit record;
begin
 perform pg_advisory_xact_lock(hashtext('bc_visual_release_v1'));
 lock table public.bc_content_items in share row exclusive mode;
 with timed as (
 select id,payload,jsonb_array_length(payload->'filler_stream') n,
 (payload#>>'{intentions,0,cue_position_index}')::int first_pos,
 (payload#>>'{intentions,-1,target_delay_seconds}')::int seed,
 array['bell','moon','key','leaf','heart','sparkle','flag','music'] icons
 from public.bc_content_items where activity_key='remember_later'
 and payload#>>'{intentions,-1,type}'='time'
), cues as (
 select *,case when first_pos is null then n/3+seed%(n/3)
 when first_pos<n/2 then n*4/5 else n/5 end pos,
 case when icons[1+seed%8]=payload#>>'{intentions,0,cue_icon}' then icons[1+(seed+1)%8] else icons[1+seed%8] end icon
 from timed
), transformed as (
 select id,jsonb_set(jsonb_set(payload,'{intentions,-1}',jsonb_build_object(
 'type','event','cue_icon',icon,'cue_position_index',pos,'response_window_items',2)),
 array['filler_stream',pos::text],'{"type":"icon","cue":true,"icon":"cue","value":"cue","matches_rule":false}'::jsonb) as updated
 from cues
), rounds as (select coalesce(updated,c.payload) p from public.bc_content_items c left join transformed using(id) where activity_key='remember_later'), bank as (select id,activity_key,level,language from public.bc_content_items where is_active or (activity_key in ('number_trails','dual_task_walk','listen_closely') and reviewed_by='ai_assisted_full_bank_review_2026-12-12'
or activity_key='remember_later' and reviewed_by='ai_assisted_remember_later_review_2026-12-12'
or activity_key='category_sort' and reviewed_by='ai_assisted_category_sort_review_2026-12-12'
or activity_key='face_name_match' and reviewed_by='ai_assisted_face_name_review_2026-12-12') union select id,activity_key,level,language from (select id,activity_key,level,language,payload,is_active from public.bc_content_items c
where content_version='2026-12-11.website-memory-v1' and language in ('en','de','es','fr','pt')
and level between 1 and 5 and nullif(trim(payload->>'prompt'),'') is not null
and case activity_key
 when 'memory_match' then jsonb_array_length(payload->'pair_items') >=2 and
 (select count(distinct nullif(trim(t->>'id'),''))=count(*) and bool_and(coalesce(nullif(t->>'emoji',''),t#>>'{visual,kind}') is not null)
 and count(distinct (coalesce(t->'visual',t->'emoji'),case when payload->>'show_labels'='true' then t->>'label' end))=count(*)
 from jsonb_array_elements(payload->'pair_items') t)
 when 'sequence_memory' then jsonb_array_length(payload->'sequence')>=2 and
 (select count(distinct t->>'id')=count(*) from jsonb_array_elements(payload->'tiles') t) and
 not exists(select from jsonb_array_elements_text(payload->'sequence') s(v) where not exists(
 select from jsonb_array_elements(payload->'tiles') t where t->>'id'=s.v))
 when 'word_recall' then jsonb_array_length(payload->'words')>=2 and jsonb_array_length(payload->'distractors')>0 and
 (select count(distinct nullif(lower(trim(w)),''))=count(*) from jsonb_array_elements_text((payload->'words')||(payload->'distractors')) s(w))
 else false end) m), cells as(select activity_key,level,count(*) n from bank where language is null or language='en' group by 1,2) select x.*, (select count(*) from bank) total,(select count(*) from cells) cells,(select min(n) from cells) smallest into audit from (select count(*) n,count(distinct p) d,count(*) filter(where
 exists(select from jsonb_array_elements(p->'intentions') i where
 i->>'type' is distinct from 'event' or p->'filler_stream'->((i->>'cue_position_index')::int)->>'cue' is distinct from 'true'
 or i->>'cue_icon' not in ('star','bell','moon','key','leaf','heart','sparkle','flag','music'))
 or not exists(select from jsonb_array_elements(p->'filler_stream') f where f->>'matches_rule'='true')
 or p#>>'{intentions,0,cue_icon}'=p#>>'{intentions,1,cue_icon}') bad from rounds) x;
 if audit.n<>400 or audit.d<>400 or audit.bad<>0 or audit.cells<>100 or audit.smallest<1 or audit.total<>11526 then
   raise exception 'Unexpected catalogue, release aborted: %',audit;
 end if;

 with timed as (
 select id,payload,jsonb_array_length(payload->'filler_stream') n,
 (payload#>>'{intentions,0,cue_position_index}')::int first_pos,
 (payload#>>'{intentions,-1,target_delay_seconds}')::int seed,
 array['bell','moon','key','leaf','heart','sparkle','flag','music'] icons
 from public.bc_content_items where activity_key='remember_later'
 and payload#>>'{intentions,-1,type}'='time'
), cues as (
 select *,case when first_pos is null then n/3+seed%(n/3)
 when first_pos<n/2 then n*4/5 else n/5 end pos,
 case when icons[1+seed%8]=payload#>>'{intentions,0,cue_icon}' then icons[1+(seed+1)%8] else icons[1+seed%8] end icon
 from timed
), transformed as (
 select id,jsonb_set(jsonb_set(payload,'{intentions,-1}',jsonb_build_object(
 'type','event','cue_icon',icon,'cue_position_index',pos,'response_window_items',2)),
 array['filler_stream',pos::text],'{"type":"icon","cue":true,"icon":"cue","value":"cue","matches_rule":false}'::jsonb) as updated
 from cues
)
 update public.bc_content_items c set payload=t.updated,content_version='visual-cue-v1'
 from transformed t where c.id=t.id;

 update public.bc_activity_levels
 set params=jsonb_set(params,'{round_type}','"event_based"'::jsonb)
 where activity_key='remember_later' and params->>'round_type' in ('time_based','dual');

 update public.bc_content_items set is_active=true
 where not is_active and reviewed_at is not null and (activity_key in ('number_trails','dual_task_walk','listen_closely') and reviewed_by='ai_assisted_full_bank_review_2026-12-12'
or activity_key='remember_later' and reviewed_by='ai_assisted_remember_later_review_2026-12-12'
or activity_key='category_sort' and reviewed_by='ai_assisted_category_sort_review_2026-12-12'
or activity_key='face_name_match' and reviewed_by='ai_assisted_face_name_review_2026-12-12');

 with validated as (select id,activity_key,level,language,payload,is_active from public.bc_content_items c
where content_version='2026-12-11.website-memory-v1' and language in ('en','de','es','fr','pt')
and level between 1 and 5 and nullif(trim(payload->>'prompt'),'') is not null
and case activity_key
 when 'memory_match' then jsonb_array_length(payload->'pair_items') >=2 and
 (select count(distinct nullif(trim(t->>'id'),''))=count(*) and bool_and(coalesce(nullif(t->>'emoji',''),t#>>'{visual,kind}') is not null)
 and count(distinct (coalesce(t->'visual',t->'emoji'),case when payload->>'show_labels'='true' then t->>'label' end))=count(*)
 from jsonb_array_elements(payload->'pair_items') t)
 when 'sequence_memory' then jsonb_array_length(payload->'sequence')>=2 and
 (select count(distinct t->>'id')=count(*) from jsonb_array_elements(payload->'tiles') t) and
 not exists(select from jsonb_array_elements_text(payload->'sequence') s(v) where not exists(
 select from jsonb_array_elements(payload->'tiles') t where t->>'id'=s.v))
 when 'word_recall' then jsonb_array_length(payload->'words')>=2 and jsonb_array_length(payload->'distractors')>0 and
 (select count(distinct nullif(lower(trim(w)),''))=count(*) from jsonb_array_elements_text((payload->'words')||(payload->'distractors')) s(w))
 else false end)
 update public.bc_content_items c set is_active=true,reviewed_at=now(),reviewed_by='automated_structure_check_visual_v1'
 from validated v where c.id=v.id and not c.is_active and c.reviewed_by is null and c.reviewed_at is null;

 if (select count(*) from public.bc_activity_levels where activity_key='remember_later' and params->>'round_type'='event_based')<>5
 or (select count(*) from public.bc_content_items where is_active)<>11526
 or exists(select from public.bc_content_items where activity_key='remember_later' and payload @> '{"intentions":[{"type":"time"}]}'::jsonb) then
   raise exception 'Release postcondition failed';
 end if;
end $release$;
